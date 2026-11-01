"""Bounded ordered-phrase lookup against the local, hash-verified collection.

Matching folds Unicode compatibility/case and apostrophes, and ignores punctuation
and spacing between word tokens. Exact means the original character span is equal.
No stemming, reordering, authorship inference, or raw-file serving is involved.
"""
from contextlib import closing
import hashlib
import json
import os
import re
import sqlite3
import threading
import unicodedata
import uuid
from pathlib import Path

from .corpora import sha256

POLICY = 'ordered-words-nfkc-casefold-v1'
WORD = re.compile(r"[^\W_]+(?:['’][^\W_]+)*", re.UNICODE)
MIN_WORDS = 4
MAX_WORDS = 120
MAX_CANDIDATES = 256  # Per source, so large sources cannot crowd out other originals.
MAX_RESULTS = 60


def tokens(text):
    return [(unicodedata.normalize('NFKC', m.group()).casefold().replace('’', "'"), m.start(), m.end()) for m in WORD.finditer(text)]


def gram(words):
    return hashlib.sha256('\x1f'.join(words).encode()).digest()[:16]


def utf16_offset(text, position):
    return len(text[:position].encode('utf-16-le')) // 2


class PhraseIndex:
    def __init__(self, library, cache_dir=None):
        self.library = library
        self.cache_dir = Path(cache_dir) if cache_dir else library.root / '.local' / 'phrases'
        self.signature = {'policy': POLICY, 'sources': [(s['id'], s['sha256'], s.get('encoding', 'utf-8-sig')) for s in library.corpora.values()]}
        self.key = sha256(json.dumps(self.signature, sort_keys=True).encode())
        self.path = self.cache_dir / f'{self.key}.sqlite'
        self.lock = threading.Lock()
        self.ready = False

    def _ensure(self):
        if self.ready:
            return
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            try:
                with closing(sqlite3.connect(self.path)) as db:
                    if db.execute('SELECT value FROM metadata').fetchone()[0] == self.key:
                        self.ready = True
                        return
            except (sqlite3.DatabaseError, TypeError):
                pass
        temp = self.path.with_suffix(f'.{uuid.uuid4().hex}.tmp')
        try:
            with closing(sqlite3.connect(temp)) as db, db:
                db.executescript('''
                    CREATE TABLE metadata(value TEXT);
                    CREATE TABLE words(source TEXT, position INTEGER, normalized TEXT, start INTEGER, end INTEGER,
                                       PRIMARY KEY(source, position)) WITHOUT ROWID;
                    CREATE TABLE grams(source TEXT, key BLOB, position INTEGER);
                ''')
                total = 0
                for source_id in self.library.corpora:
                    text, _ = self.library.read_source(source_id)
                    if len(text) > 10_000_000:
                        raise ValueError('This source exceeds the phrase-index size limit.')
                    rows = tokens(text)
                    total += len(rows)
                    if total > 2_000_000:
                        raise ValueError('The collection exceeds the phrase-index size limit.')
                    db.executemany('INSERT INTO words VALUES (?,?,?,?,?)', ((source_id, i, word, start, end) for i, (word, start, end) in enumerate(rows)))
                    db.executemany('INSERT INTO grams VALUES (?,?,?)', ((source_id, gram([r[0] for r in rows[i:i + MIN_WORDS]]), i) for i in range(len(rows) - MIN_WORDS + 1)))
                db.execute('CREATE INDEX phrase_grams ON grams(source, key, position)')
                db.execute('INSERT INTO metadata VALUES (?)', (self.key,))
            os.replace(temp, self.path)
            self.ready = True
        finally:
            temp.unlink(missing_ok=True)

    def lookup(self, text):
        if not isinstance(text, str) or len(text) > 2000:
            raise ValueError('Phrase lookup accepts at most 2,000 characters.')
        query = tokens(text)
        if len(query) > MAX_WORDS:
            raise ValueError('Phrase lookup accepts at most 120 words.')
        response = {'version': 1, 'text': text, 'policy': POLICY, 'minimumWords': MIN_WORDS,
                    'collectionKey': self.key, 'offsetUnit': 'utf16', 'sourceTextBasis': 'decoded-source-lf', 'matches': [], 'limited': False}
        if len(query) < MIN_WORDS:
            return response
        with self.lock:
            self._ensure()
            query_grams = {}
            for i in range(len(query) - MIN_WORDS + 1):
                query_grams.setdefault(gram([r[0] for r in query[i:i + MIN_WORDS]]), []).append(i)
            candidates = []
            with closing(sqlite3.connect(self.path)) as db:
                placeholders = ','.join('?' for _ in query_grams)
                for source_id in self.library.corpora:
                    hits = db.execute(f'SELECT key, position FROM grams WHERE source=? AND key IN ({placeholders}) ORDER BY position LIMIT ?', (source_id, *query_grams, MAX_CANDIDATES + 1)).fetchall()
                    response['limited'] |= len(hits) > MAX_CANDIDATES
                    checked = 0
                    for key, position in hits[:MAX_CANDIDATES]:
                        for qi in query_grams[key]:
                            checked += 1
                            if checked > MAX_CANDIDATES:
                                response['limited'] = True
                                break
                            original = db.execute('SELECT normalized, start, end FROM words WHERE source=? AND position>=? AND position<? ORDER BY position', (source_id, position, position + len(query) - qi)).fetchall()
                            length = 0
                            for left, right in zip(query[qi:], original):
                                if left[0] != right[0]:
                                    break
                                length += 1
                            if length >= MIN_WORDS:
                                candidates.append((length, source_id, qi, qi + length, original[0][1], original[length - 1][2]))
                        if checked > MAX_CANDIDATES:
                            break
            # Prefer longest spans; retain different originals, not nested duplicates.
            chosen = []
            for hit in sorted(candidates, key=lambda row: (-row[0], row[2], row[1], row[4])):
                length, source_id, begin, end, start, stop = hit
                if any(old[1] == source_id and old[2] <= begin and old[3] >= end for old in chosen):
                    continue
                chosen.append(hit)
            response['limited'] |= len(chosen) > MAX_RESULTS
            originals = {}
            for length, source_id, begin, end, start, stop in chosen[:MAX_RESULTS]:
                if source_id not in originals:
                    originals[source_id] = self.library.read_source(source_id)
                original, normalized_hash = originals[source_id]
                query_start, query_end = query[begin][1], query[end - 1][2]
                excerpt_start, excerpt_end = max(0, start - 140), min(len(original), stop + 140)
                excerpt = original[excerpt_start:excerpt_end]
                source = self.library.corpora[source_id]
                response['matches'].append({
                    'sourceId': source_id, 'title': source['title'], 'author': source.get('author'),
                    'sourceHash': source['sha256'], 'decodedHash': normalized_hash,
                    'start': utf16_offset(text, query_start), 'end': utf16_offset(text, query_end),
                    'sourceStart': utf16_offset(original, start), 'sourceEnd': utf16_offset(original, stop),
                    'wordCount': length, 'kind': 'exact' if text[query_start:query_end] == original[start:stop] else 'normalized',
                    'excerpt': excerpt, 'highlightStart': utf16_offset(excerpt, start - excerpt_start),
                    'highlightEnd': utf16_offset(excerpt, stop - excerpt_start),
                })
        return response
