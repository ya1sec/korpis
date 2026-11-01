import json
import tempfile
import unittest
from pathlib import Path

from korpis.corpora import Library, sha256
from korpis.phrases import PhraseIndex, tokens


class PhraseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'data/texts').mkdir(parents=True)
        self.texts = {
            'one': 'Before. 😀 The quiet moon opens a little door. After this, rain arrives.',
            'two': 'A preface: the QUIET moon, opens a little door! Another ending.',
            'three': 'A moon that opens quiet doors is not the same ordered phrase.',
        }
        sources = []
        for key, text in self.texts.items():
            (self.root / 'data/texts' / f'{key}.txt').write_text(text)
            sources.append({'id': key, 'title': key.title(), 'author': None, 'path': f'data/texts/{key}.txt', 'sha256': sha256(text.encode()), 'encoding': 'utf-8'})
        (self.root / 'data/manifest.json').write_text(json.dumps({'corpora': sources}))
        (self.root / 'data/recipes.json').write_text(json.dumps({'recipes': [{'id': 'test', 'sources': [{'id': 'one', 'weight': 1}]}]}))
        self.library = Library(self.root)
        self.index = PhraseIndex(self.library)

    def test_longest_ordered_matches_include_multiple_originals_and_exactness(self):
        report = self.index.lookup('The quiet moon opens a little door')
        self.assertEqual({m['sourceId'] for m in report['matches']}, {'one', 'two'})
        self.assertEqual(len(report['matches']), 2)
        self.assertEqual({m['wordCount'] for m in report['matches']}, {7})
        kinds = {m['sourceId']: m['kind'] for m in report['matches']}
        self.assertEqual(kinds, {'one': 'exact', 'two': 'normalized'})
        for match in report['matches']:
            self.assertEqual(match['sourceHash'], self.library.corpora[match['sourceId']]['sha256'])
            self.assertLessEqual(len(match['excerpt']), 330)

    def test_no_stemming_or_word_reordering_and_minimum_length(self):
        for text in ['moon quiet the opens', 'The quiet moon', 'the silent planet opens a little gate']:
            self.assertEqual(self.index.lookup(text)['matches'], [])

    def test_unicode_offsets_round_trip_as_javascript_utf16(self):
        query = '😀 The quiet moon opens a little door'
        report = self.index.lookup(query)
        match = next(m for m in report['matches'] if m['sourceId'] == 'one')
        decode_slice = lambda text, start, end: text.encode('utf-16-le')[start * 2:end * 2].decode('utf-16-le')
        self.assertEqual(decode_slice(query, match['start'], match['end']), 'The quiet moon opens a little door')
        self.assertEqual(decode_slice(self.texts['one'], match['sourceStart'], match['sourceEnd']), 'The quiet moon opens a little door')
        self.assertEqual(decode_slice(match['excerpt'], match['highlightStart'], match['highlightEnd']), 'The quiet moon opens a little door')

    def test_current_edited_text_is_checked_not_old_ancestry(self):
        self.assertTrue(self.index.lookup('The quiet moon opens a little door')['matches'])
        self.assertEqual(self.index.lookup('the changed word collage floats away')['matches'], [])

    def test_cached_index_reopens_and_changed_source_hash_builds_new_index(self):
        expected = self.index.lookup('The quiet moon opens a little door')
        self.assertEqual(PhraseIndex(self.library).lookup(expected['text']), expected)
        self.index.path.write_text('broken')
        self.assertEqual(PhraseIndex(self.library).lookup(expected['text']), expected)
        path = self.root / 'data/texts/one.txt'
        path.write_text('a different text has replaced this source')
        with self.assertRaisesRegex(ValueError, 'Source changed'):
            PhraseIndex(self.library).lookup(expected['text'])

    def test_input_and_repeated_match_limits(self):
        for text in [None, 'a' * 2001, 'word ' * 121]:
            with self.assertRaises(ValueError):
                self.index.lookup(text)
        self.assertEqual(tokens('DON’T stop, go now')[0][0], "don't")
        repeated = ('the quiet moon opens a little door\n' * 300)
        path = self.root / 'data/texts/one.txt'
        path.write_text(repeated)
        self.library.corpora['one']['sha256'] = sha256(repeated.encode())
        report = PhraseIndex(self.library).lookup('the quiet moon opens a little door')
        self.assertTrue(report['limited'])
        self.assertLessEqual(len(report['matches']), 60)
        self.assertIn('two', {m['sourceId'] for m in report['matches']})
