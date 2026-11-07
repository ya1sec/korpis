"""Reproducible offline export of hash-verified Markovify models for Workers.

Only this builder imports/trains the Python engine. Artifacts retain exact float64
transition weights and Markovify's rejoined overlap text; sources stay unchanged.
"""
import argparse
from array import array
import hashlib
from importlib.metadata import version
import json
from pathlib import Path
import struct
import sys
import time

from markovify.chain import BEGIN, END

from .corpora import Library
from .generation import Engine

FORMAT_VERSION = 1
BUILDER_VERSION = 'korpis-worker-build-v1'
MAGIC = b'KORPIS01'
MISSING_STATE = 0xffffffff


def canonical_json(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def encode_model(model):
    """Return the portable little-endian binary and its explicit section layout."""
    chain = model.chain.model
    vocabulary = sorted({BEGIN, END} | {word for state in chain for word in state} | {word for options in chain.values() for word in options})
    word_ids = {word: i for i, word in enumerate(vocabulary)}
    states = sorted((tuple(word_ids[word] for word in state), state) for state in chain)
    state_indices = {state: i for i, (_, state) in enumerate(states)}
    edge_count = sum(len(options) for options in chain.values())
    begin_state = state_indices[(BEGIN,) * model.state_size]
    dictionary = bytearray()
    dictionary_offsets = array('I', [0])
    for word in vocabulary:
        dictionary.extend(word.encode('utf-8'))
        dictionary_offsets.append(len(dictionary))
    state_words = array('I')
    row_offsets = array('I', [0])
    edge_tokens = array('I')
    edge_next_states = array('I')
    edge_weights = array('d')
    for ids, state in states:
        state_words.extend(ids)
        # Preserve insertion order: a seed selects against this exact weight order.
        for word, weight in chain[state].items():
            edge_tokens.append(word_ids[word])
            next_state = (*state[1:], word)
            edge_next_states.append(state_indices.get(next_state, MISSING_STATE) if word != END else MISSING_STATE)
            edge_weights.append(weight)
        row_offsets.append(len(edge_tokens))
    overlap = model.rejoined_text.encode('utf-8')
    output = bytearray(64)
    output[:8] = MAGIC
    struct.pack_into('<9I', output, 8, FORMAT_VERSION, model.state_size, len(vocabulary), len(states), edge_count,
                     begin_state, word_ids[END], len(dictionary), len(overlap))
    layout = {}

    def section(name, values, kind):
        output.extend(b'\0' * (-len(output) % 8))
        start = len(output)
        if isinstance(values, array):
            if sys.byteorder != 'little':
                values.byteswap()
            data = values.tobytes()
            count = len(values)
        else:
            data = values
            count = len(values)
        output.extend(data)
        layout[name] = {'offset': start, 'byteLength': len(data), 'count': count, 'type': kind}

    section('dictionaryOffsets', dictionary_offsets, 'uint32')
    section('dictionary', dictionary, 'utf8')
    section('states', state_words, 'uint32')
    section('rowOffsets', row_offsets, 'uint32')
    section('edgeTokens', edge_tokens, 'uint32')
    section('edgeNextStates', edge_next_states, 'uint32')
    section('edgeWeights', edge_weights, 'float64')
    section('overlap', overlap, 'utf8')
    stats = {'vocabulary': len(vocabulary), 'states': len(states), 'edges': edge_count,
             'beginState': begin_state, 'endToken': word_ids[END], 'dictionaryBytes': len(dictionary),
             'overlapBytes': len(overlap), 'bytes': len(output)}
    return bytes(output), layout, stats


def build(output_dir=None, library=None, recipe_id='full', strategies=('newline', 'sentence'), state_sizes=(1, 2, 3)):
    library = library or Library()
    output_dir = Path(output_dir) if output_dir else library.root / '.local' / 'worker-models'
    output_dir.mkdir(parents=True, exist_ok=True)
    engine = Engine(library)
    if recipe_id not in library.recipes:
        raise ValueError('Choose an available recipe.')
    if any(strategy not in ('newline', 'sentence') for strategy in strategies):
        raise ValueError('Invalid strategy.')
    if any(type(size) is not int or size not in (1, 2, 3) for size in state_sizes):
        raise ValueError('Invalid state size.')
    entries = []
    recipe = library.recipes[recipe_id]
    for strategy in sorted(set(strategies)):
        for state_size in sorted(set(state_sizes)):
            model, signature = engine._model(recipe, strategy, state_size)
            data, layout, stats = encode_model(model)
            checksum = sha256(data)
            filename = f'{recipe_id}-{strategy}-{state_size}.{checksum}.bin'
            path = output_dir / filename
            path.write_bytes(data)
            entries.append({'id': f'{recipe_id}:{strategy}:{state_size}', 'recipeId': recipe_id,
                            'strategy': strategy, 'stateSize': state_size, 'file': filename,
                            'key': f'models/v1/{filename}', 'sha256': checksum,
                            'bytes': len(data), 'layout': layout, 'stats': stats, 'signature': signature})
            # Avoid retaining all six Python object graphs while building.
            engine.memory.clear()
            del model, data
    manifest = {'format': 'korpis-worker-model', 'formatVersion': FORMAT_VERSION,
                'builderVersion': BUILDER_VERSION, 'engine': {'name': 'markovify', 'version': version('markovify')},
                'preprocessing': 'preserve-lines-v1', 'recipe': recipe,
                'limits': {'maxWords': 60, 'attemptsPerPassage': 40, 'maxCount': 12},
                'overlap': {'ratio': 0.7, 'total': 15, 'rounding': 'python-ties-to-even',
                            'comparison': 'case-sensitive-substring-in-markovify-rejoined-text'},
                'models': entries}
    encoded = canonical_json(manifest) + b'\n'
    (output_dir / 'manifest.json').write_bytes(encoded)
    (output_dir / 'manifest.sha256').write_text(sha256(encoded) + '  manifest.json\n')
    return manifest


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, help='Artifact directory (default: .local/worker-models)')
    parser.add_argument('--recipe', default='full')
    parser.add_argument('--strategy', choices=('newline', 'sentence'), action='append', help='Repeat to select strategies; default: both')
    parser.add_argument('--state-size', type=int, choices=(1, 2, 3), action='append', help='Repeat to select context sizes; default: all three')
    args = parser.parse_args(argv)
    started = time.monotonic()
    manifest = build(args.output, recipe_id=args.recipe, strategies=args.strategy or ('newline', 'sentence'), state_sizes=args.state_size or (1, 2, 3))
    for model in manifest['models']:
        print(f"{model['id']}: {model['bytes']:,} bytes; {model['sha256']}")
    print(f'Built {len(manifest["models"])} artifacts in {time.monotonic() - started:.3f}s.')


if __name__ == '__main__':
    main()
