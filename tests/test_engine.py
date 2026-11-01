import json
import random
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from korpis.corpora import Library, sha256, ROOT
from korpis.generation import Engine


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'data/texts').mkdir(parents=True)
        rng = random.Random(12)
        text = '\n'.join(' '.join(rng.choices(['moon', 'rain', 'door', 'window', 'sea', 'bird', 'sun', 'garden'], k=24)) for _ in range(80))
        (self.root / 'data/texts/test.txt').write_text(text)
        source = {'id': 'sparse-19', 'title': 'Fixture', 'path': 'data/texts/test.txt', 'sha256': sha256(text.encode())}
        recipe = {'id': 'poem', 'name': 'Test', 'sources': [{'id': 'sparse-19', 'weight': 1}]}
        (self.root / 'data/manifest.json').write_text(json.dumps({'corpora': [source]}))
        (self.root / 'data/recipes.json').write_text(json.dumps({'recipes': [recipe]}))
        self.engine = Engine(Library(self.root))

    def test_seed_cache_and_metadata_round_trip(self):
        state = random.getstate()
        one = self.engine.generate('poem', count=3, seed=42)
        two = Engine(Library(self.root)).generate('poem', count=3, seed=42)
        self.assertEqual(one['lines'], two['lines'])
        self.assertTrue(one['lines'])
        self.assertEqual(one['signature'], two['signature'])
        self.assertEqual(random.getstate(), state)
        self.assertEqual(len(list((self.root / '.local/models').glob('*.json'))), 1)

    def test_balanced_model_seed_and_json_cache_are_deterministic(self):
        recipe = self.engine.library.recipes['poem']
        recipe['balancing'] = 'equal-transition-mass-v1'
        first = self.engine.generate('poem', count=3, seed=41)
        second_engine = Engine(self.engine.library)
        second = second_engine.generate('poem', count=3, seed=41)
        self.assertEqual(first['lines'], second['lines'])
        self.assertEqual(first['signature'], second['signature'])
        self.assertEqual(first['signature']['recipe']['balancing'], 'equal-transition-mass-v1')

    def test_failure_is_bounded_and_returns_partial_result(self):
        with patch.object(self.engine, '_walk', return_value=None) as walk:
            result = self.engine.generate('poem', count=2)
        self.assertEqual(walk.call_count, 80)
        self.assertTrue(result['partial'])
        self.assertEqual(result['lines'], [])

    def test_input_validation(self):
        for kwargs in [{'recipe_id': 'missing'}, {'count': 13}, {'count': True}, {'state_size': 4}, {'seed': -1}, {'strategy': 'invented'}]:
            with self.assertRaises(ValueError):
                self.engine.generate(**kwargs)

    def test_source_changes_invalidate_before_cache_lookup(self):
        self.engine.generate('poem', count=1)
        (self.root / 'data/texts/test.txt').write_text('changed')
        with self.assertRaisesRegex(ValueError, 'Source changed'):
            self.engine.generate('poem')

    def test_missing_and_empty_sources(self):
        (self.root / 'data/texts/test.txt').unlink()
        with self.assertRaises(OSError):
            self.engine.generate('poem')
        (self.root / 'data/texts/test.txt').write_bytes(b'')
        self.engine.library.corpora['sparse-19']['sha256'] = sha256(b'')
        with self.assertRaisesRegex(ValueError, 'Empty source'):
            self.engine.generate('poem')

    def test_cache_corruption_rebuilds(self):
        self.engine.generate('poem', count=1)
        for p in (self.root / '.local/models').glob('*.json'):
            p.write_text('broken')
        result = Engine(Library(self.root)).generate('poem', count=1)
        self.assertTrue(result['lines'])

    def test_full_recipe_includes_every_source_and_balances_transition_mass(self):
        library = Library()
        full = library.recipes['full']
        self.assertEqual({s['id'] for s in full['sources']}, set(library.corpora))
        self.assertEqual(len(full['sources']), 19)
        self.assertEqual(full['balancing'], 'equal-transition-mass-v1')
        class Part:
            def __init__(self, count):
                self.chain = type('Chain', (), {'model': {('start',): {'end': count}}})()
        parts = [Part(10), Part(10000)]
        balanced = {'sources': [{'weight': 1}, {'weight': 1}], 'balancing': full['balancing']}
        weights = Engine._weights(parts, balanced)
        self.assertAlmostEqual(weights[0] * 10, weights[1] * 10000)
        self.assertEqual(Engine._weights(parts, {'sources': [{'weight': 2}, {'weight': 3}]}), [2, 3])
        self.assertEqual(library.recipes['modernists']['sources'], [{'id': 'kafka', 'weight': 1}, {'id': 'macbeth', 'weight': 1.5}, {'id': 'beckett', 'weight': 1}])

    def test_walk_cannot_loop_forever(self):
        class Cyclic:
            state_size = 1
            chain = type('Chain', (), {'model': {('___BEGIN__',): {'a': 1}, ('a',): {'a': 1}}})()
        self.assertIsNone(Engine._walk(Cyclic(), random.Random(0), 60))

    def test_all_migrated_files_and_sources_match_hashes(self):
        for entry in json.loads((ROOT / 'docs/migration-map.json').read_text())['files']:
            if 'to' in entry:
                self.assertEqual(sha256((ROOT / entry['to']).read_bytes()), entry['sha256'], entry['to'])
        library = Library()
        for source in library.corpora:
            self.assertTrue(library.read_source(source)[0])


if __name__ == '__main__':
    unittest.main()
