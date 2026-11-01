"""Bounded Markov walks, weighted recipes, and rebuildable JSON caches."""
import copy
import json
import os
import random
import secrets
import threading
import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path

import markovify
from markovify.chain import BEGIN, END

from .corpora import Library, sha256


class Engine:
    def __init__(self, library=None, cache_dir=None):
        self.library = library or Library()
        self.cache_dir = Path(cache_dir) if cache_dir else self.library.root / '.local' / 'models'
        self.memory = OrderedDict()
        self.lock = threading.Lock()

    def _model(self, recipe, strategy, state_size):
        texts, hashes = [], []
        for source in recipe['sources']:
            text, normalized = self.library.read_source(source['id'])
            texts.append(text)
            hashes.append({'id': source['id'], 'raw': self.library.corpora[source['id']]['sha256'], 'normalized': normalized})
        signature = {'engine': version('markovify'), 'preprocessing': 'preserve-lines-v1', 'recipe': recipe,
                     'strategy': strategy, 'stateSize': state_size, 'hashes': hashes}
        key = sha256(json.dumps(signature, sort_keys=True).encode())
        if key in self.memory:
            self.memory.move_to_end(key)
            return self.memory[key], signature
        model = None
        path = self.cache_dir / f'{key}.json'
        cls = markovify.NewlineText if strategy == 'newline' else markovify.Text
        try:
            model = cls.from_json(path.read_text())
            if model.state_size != state_size or not model.chain.model:
                model = None
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            pass
        if model is None:
            parts = [cls(text, state_size=state_size) for text in texts]
            if any(not part.chain.model for part in parts):
                raise ValueError('This source has too little usable text for these settings.')
            weights = self._weights(parts, recipe)
            model = markovify.combine(parts, weights)
            try:
                self.cache_dir.mkdir(parents=True, exist_ok=True)
                temp = path.with_suffix(f'.{uuid.uuid4().hex}.tmp')
                temp.write_text(model.to_json())
                os.replace(temp, path)
            except OSError:
                # A cache failure must not prevent the writer from generating.
                pass
        self.memory[key] = model
        while len(self.memory) > 3:
            self.memory.popitem(last=False)
        return model, signature

    @staticmethod
    def _weights(parts, recipe):
        weights = [source['weight'] for source in recipe['sources']]
        if recipe.get('balancing') == 'equal-transition-mass-v1':
            masses = [sum(sum(options.values()) for options in part.chain.model.values()) for part in parts]
            # Normalize total transition counts, not original text or parsed lines.
            # The common scale keeps values numerically comfortable without changing ratios.
            scale = sum(masses) / len(masses)
            return [weight * scale / mass for weight, mass in zip(weights, masses)]
        return weights

    @staticmethod
    def _walk(model, rng, max_words):
        state = (BEGIN,) * model.state_size
        words = []
        for _ in range(max_words + 1):
            transitions = model.chain.model.get(state)
            if not transitions:
                return None
            word = rng.choices(list(transitions), weights=list(transitions.values()), k=1)[0]
            if word == END:
                return words if words else None
            if len(words) == max_words:
                return None
            words.append(word)
            state = (*state[1:], word)
        return None

    def generate(self, recipe_id='modernists', count=6, strategy='newline', state_size=2, seed=None):
        if recipe_id not in self.library.recipes:
            raise ValueError('Choose an available recipe.')
        if type(count) is not int or not 1 <= count <= 12:
            raise ValueError('Batch size must be between 1 and 12.')
        if strategy not in ('newline', 'sentence') or type(state_size) is not int or state_size not in (1, 2, 3):
            raise ValueError('Choose a valid strategy and state size (1–3).')
        if seed is not None and (type(seed) is not int or not 0 <= seed <= 2**53 - 1):
            raise ValueError('Seed must be a nonnegative safe integer.')
        seed = seed if seed is not None else secrets.randbits(48)
        recipe = copy.deepcopy(self.library.recipes[recipe_id])
        rng = random.Random(seed)
        # Serializes training/cache changes; random state belongs to this request.
        with self.lock:
            model, signature = self._model(recipe, strategy, state_size)
            lines = []
            for _ in range(count * 40):
                if len(lines) == count:
                    break
                words = self._walk(model, rng, 60)
                if words and model.test_sentence_output(words, 0.7, 15):
                    text = model.sentence_join(words)
                    if text not in lines:
                        lines.append(text)
        return {'id': str(uuid.uuid4()), 'createdAt': datetime.now(timezone.utc).isoformat(),
                'recipe': recipe, 'signature': signature, 'seed': seed, 'lines': lines,
                'requested': count, 'partial': len(lines) < count,
                'limits': {'attempts': count * 40, 'maxWords': 60},
                'message': '' if len(lines) == count else 'Only a few passages emerged. Try another batch, a smaller state size, or another source.'}
