"""Explicit source and recipe registries. Importing this module performs no IO."""
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def sha256(text):
    return hashlib.sha256(text).hexdigest()


class Library:
    def __init__(self, root=ROOT):
        self.root = Path(root).resolve()
        self.corpora = self._read('manifest.json', 'corpora')
        self.recipes = self._read('recipes.json', 'recipes')
        for recipe in self.recipes.values():
            sources = recipe.get('sources', [])
            if not sources or len({s['id'] for s in sources}) != len(sources):
                raise ValueError('Recipes need distinct sources.')
            for source in sources:
                weight = source.get('weight')
                if source['id'] not in self.corpora or type(weight) not in (int, float) or not math.isfinite(weight) or weight <= 0:
                    raise ValueError('Unknown source or invalid recipe weight.')

    def _read(self, filename, key):
        rows = json.loads((self.root / 'data' / filename).read_text())[key]
        result = {row['id']: row for row in rows}
        if len(result) != len(rows):
            raise ValueError('Duplicate registry IDs.')
        return result

    def read_source(self, source_id):
        source = self.corpora[source_id]
        path = (self.root / source['path']).resolve()
        if not path.is_relative_to(self.root / 'data' / 'texts'):
            raise ValueError('Source is outside the text collection.')
        raw = path.read_bytes()
        if sha256(raw) != source['sha256']:
            raise ValueError(f"Source changed: {source['title']}. Update its manifest hash before rebuilding.")
        text = raw.decode(source.get('encoding', 'utf-8-sig')).replace('\r\n', '\n').replace('\r', '\n')
        if not text.strip():
            raise ValueError(f"Empty source: {source['title']}")
        return text, sha256(text.encode())

    def catalog(self):
        return {'recipes': list(self.recipes.values()), 'corpora': list(self.corpora.values())}
