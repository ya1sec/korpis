import json
import random
import struct
import tempfile
import unittest
from pathlib import Path

from markovify.chain import END

from korpis.corpora import Library, sha256
from korpis.generation import Engine
from korpis.worker_build import build, canonical_json, MAGIC, MISSING_STATE


def decode(data, entry):
    layout = entry['layout']

    def numbers(name, code):
        section = layout[name]
        return struct.unpack_from('<' + str(section['count']) + code, data, section['offset'])

    offsets = numbers('dictionaryOffsets', 'I')
    dictionary = layout['dictionary']
    start = dictionary['offset']
    words = [data[start + offsets[i]:start + offsets[i + 1]].decode('utf-8') for i in range(len(offsets) - 1)]
    return {'words': words, 'states': numbers('states', 'I'), 'rows': numbers('rowOffsets', 'I'),
            'tokens': numbers('edgeTokens', 'I'), 'next': numbers('edgeNextStates', 'I'),
            'weights': numbers('edgeWeights', 'd')}


def binary_walk(decoded, entry, rng, max_words=60):
    state = entry['stats']['beginState']
    words = []
    for _ in range(max_words + 1):
        if state == MISSING_STATE:
            return None
        start, stop = decoded['rows'][state:state + 2]
        edge = rng.choices(range(start, stop), weights=decoded['weights'][start:stop], k=1)[0]
        token = decoded['tokens'][edge]
        if token == entry['stats']['endToken']:
            return words if words else None
        if len(words) == max_words:
            return None
        words.append(decoded['words'][token])
        state = decoded['next'][edge]
    return None


class WorkerBuildTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'data/texts').mkdir(parents=True)
        rng = random.Random(17)
        vocabulary = ['moon', 'rain', 'door', 'window', 'sea', 'bird', 'sun', 'garden', 'café', '🌙']
        sources = []
        for index, count in enumerate([12, 80]):
            text = '\n'.join('The ' + ' '.join(rng.choices(vocabulary, k=18)) + '.' for _ in range(count))
            path = f'data/texts/source{index}.txt'
            (self.root / path).write_text(text)
            sources.append({'id': f'source{index}', 'title': f'Source {index}', 'path': path, 'sha256': sha256(text.encode())})
        recipe = {'id': 'full', 'name': 'Full corpus', 'balancing': 'equal-transition-mass-v1',
                  'sources': [{'id': s['id'], 'weight': 1} for s in sources]}
        (self.root / 'data/manifest.json').write_text(json.dumps({'corpora': sources}))
        (self.root / 'data/recipes.json').write_text(json.dumps({'recipes': [recipe]}))
        self.library = Library(self.root)

    def test_all_six_configs_are_byte_reproducible_across_fresh_and_cached_builds(self):
        first_dir, second_dir = self.root / 'first', self.root / 'second'
        first = build(first_dir, self.library)
        second = build(second_dir, self.library)
        self.assertEqual(len(first['models']), 6)
        self.assertEqual(first, second)
        self.assertEqual((first_dir / 'manifest.json').read_bytes(), (second_dir / 'manifest.json').read_bytes())
        for entry in first['models']:
            one = (first_dir / entry['file']).read_bytes()
            self.assertEqual(one, (second_dir / entry['file']).read_bytes())
            self.assertEqual(sha256(one), entry['sha256'])
            self.assertEqual(len(one), entry['bytes'])
            self.assertEqual(one[:8], MAGIC)
            self.assertEqual(struct.unpack_from('<I', one, 8)[0], 1)
            self.assertEqual(one[44:64], b'\0' * 20)
            for section in entry['layout'].values():
                self.assertEqual(section['offset'] % 8, 0)
                self.assertLessEqual(section['offset'] + section['byteLength'], len(one))
            self.assertEqual(entry['signature']['recipe']['balancing'], 'equal-transition-mass-v1')
            self.assertEqual(len(entry['signature']['hashes']), 2)
        manifest_bytes = (first_dir / 'manifest.json').read_bytes()
        self.assertEqual(manifest_bytes, canonical_json(first) + b'\n')
        self.assertTrue((first_dir / 'manifest.sha256').read_text().startswith(sha256(manifest_bytes)))

    def test_binary_walk_preserves_every_transition_weight_order_and_reference_walk(self):
        output = self.root / 'models'
        manifest = build(output, self.library)
        engine = Engine(self.library)
        for entry in manifest['models']:
            model, _ = engine._model(self.library.recipes['full'], entry['strategy'], entry['stateSize'])
            data = (output / entry['file']).read_bytes()
            decoded = decode(data, entry)
            size = entry['stateSize']
            for index in range(entry['stats']['states']):
                state = tuple(decoded['words'][word] for word in decoded['states'][index * size:(index + 1) * size])
                start, stop = decoded['rows'][index:index + 2]
                actual = [(decoded['words'][decoded['tokens'][edge]], decoded['weights'][edge]) for edge in range(start, stop)]
                self.assertEqual(actual, list(model.chain.model[state].items()))
                for edge in range(start, stop):
                    word = decoded['words'][decoded['tokens'][edge]]
                    next_index = decoded['next'][edge]
                    if word == END:
                        self.assertEqual(next_index, MISSING_STATE)
                    elif next_index != MISSING_STATE:
                        next_state = tuple(decoded['words'][word_id] for word_id in decoded['states'][next_index * size:(next_index + 1) * size])
                        self.assertEqual(next_state, (*state[1:], word))
            overlap = entry['layout']['overlap']
            self.assertEqual(data[overlap['offset']:overlap['offset'] + overlap['byteLength']].decode(), model.rejoined_text)
            for seed in range(50):
                self.assertEqual(binary_walk(decoded, entry, random.Random(seed)), Engine._walk(model, random.Random(seed), 60))

    def test_changed_original_is_rejected_even_when_model_cache_exists(self):
        build(self.root / 'out', self.library, strategies=['newline'], state_sizes=[1])
        (self.root / 'data/texts/source0.txt').write_text('changed original')
        with self.assertRaisesRegex(ValueError, 'Source changed'):
            build(self.root / 'out', self.library, strategies=['newline'], state_sizes=[1])

    def test_invalid_configuration_does_not_silently_reduce_parameter_surface(self):
        for kwargs in [{'recipe_id': 'missing'}, {'strategies': ['other']}, {'state_sizes': [4]}, {'state_sizes': [True]}]:
            with self.assertRaises(ValueError):
                build(self.root / 'out', self.library, **kwargs)
