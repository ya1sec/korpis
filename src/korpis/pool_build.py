"""Build deterministic passage batches and prepared phrase matches for the free site."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
from .corpora import Library
from .generation import Engine
from .phrases import PhraseIndex
from .web import WEB_ASSETS
from .worker_build import canonical_json


def copy_web_assets(source, output):
    """Use the local server's allowlist. Git-ignored files can still be deployed."""
    assets = set(WEB_ASSETS.values())
    for path in output.rglob('*'):
        relative = path.relative_to(output)
        if path.is_symlink() or (path.is_file() and relative.parts[0] != '_pool'
                                 and relative.as_posix() not in assets):
            raise ValueError(f'Unexpected public asset: {relative}. Check the output directory.')
    for name in sorted(assets):
        src, dest = source / name, output / name
        if src.is_symlink() or not src.resolve().is_relative_to(source.resolve()):
            raise ValueError(f'Invalid web asset: {name}')
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)


def build(output=None, batches=12):
    library = Library()
    engine, phrases = Engine(library), PhraseIndex(library)
    output = Path(output) if output else library.root / '.local/public-site'
    output.mkdir(parents=True, exist_ok=True)
    copy_web_assets(library.root / 'web', output)
    pool = output / '_pool'
    if pool.exists():
        shutil.rmtree(pool)
    pool.mkdir(exist_ok=True)
    configs = {}
    catalog = library.catalog()
    catalog['deployment'] = {'generation': 'prepared-pool', 'export': 'browser', 'matches': 'prepared-passages'}
    catalog['corpora'] = [{k: s.get(k) for k in ('id','title','author','sha256','rights')} for s in catalog['corpora']]
    reports = {}
    total = 0
    for recipe in library.recipes:
        for strategy in ('newline', 'sentence'):
            for size in (1, 2, 3):
                key = f'{recipe}/{strategy}/{size}'
                count = batches * (3 if recipe in ('full', 'modernists') else 1)
                for i in range(count):
                    seed = int.from_bytes(hashlib.sha256(f'korpis-pool-v1:{key}:{i}'.encode()).digest()[:6], 'big')
                    batch = engine.generate(recipe, 6, strategy, size, seed)
                    batch['id'] = f'pool-{recipe}-{strategy}-{size}-{i}'
                    batch['createdAt'] = '2026-11-22T00:00:00Z'
                    batch['generationMode'] = 'prepared-pool-v1'
                    batch['phraseMatches'] = []
                    for line in batch['lines']:
                        digest = hashlib.sha256(line.encode()).hexdigest()
                        if digest not in reports:
                            reports[digest] = phrases.lookup(line)
                        batch['phraseMatches'].append(reports[digest])
                    path = pool / key / f'{i}.json'
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(canonical_json(batch))
                    total += len(batch['lines'])
                configs[key] = count
                print(f'{key}: {count} batches', flush=True)
        engine.memory.clear()
    (pool / 'catalog.json').write_bytes(canonical_json(catalog))
    # Small manifest is bundled into the Worker; passage bodies are static assets.
    config = {'version': 1, 'configs': configs, 'passages': total, 'uniquePassages': len(reports)}
    (library.root / 'workers/src/pool-manifest.json').write_bytes(canonical_json(config) + b'\n')
    print(f'Prepared {total} passages ({len(reports)} unique)', flush=True)
    return config


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--batches', type=int, default=12)
    args = parser.parse_args()
    if not 1 <= args.batches <= 24:
        parser.error('--batches must be 1–24')
    build(args.output, args.batches)
