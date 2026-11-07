import { readFile, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const cwd = new URL('../', import.meta.url).pathname;
const root = new URL('../../.local/worker-models/', import.meta.url);
const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const manifestBytes = await readFile(new URL('manifest.json', root));
const hash = createHash('sha256').update(manifestBytes).digest('hex');
if (config.vars.MODEL_MANIFEST !== `models/v1/manifest.${hash}.json`) throw new Error('Update MODEL_MANIFEST to the current manifest SHA256 before seeding.');
const manifest = JSON.parse(manifestBytes);
const bucket = config.r2_buckets.find(b => b.binding === 'MODELS').bucket_name;
for (const entry of [...manifest.models, { key: config.vars.MODEL_MANIFEST, file: 'manifest.json', sha256: hash }]) {
  const file = new URL(entry.file, root).pathname;
  const actual = createHash('sha256').update(await readFile(file)).digest('hex');
  if (actual !== entry.sha256) throw new Error(`Checksum mismatch: ${entry.file}`);
  execFileSync(new URL('../node_modules/.bin/wrangler', import.meta.url).pathname,
    ['r2', 'object', 'put', `${bucket}/${entry.key}`, '--file', file, '--local'], { cwd, stdio: 'inherit' });
}
try { await writeFile(new URL('../.dev.vars', import.meta.url), `API_TOKEN=${randomBytes(32).toString('hex')}\n`, { flag: 'wx', mode: 0o600 }); }
catch (error) { if (error.code !== 'EEXIST') throw error; }
console.log('Local R2 seeded. API_TOKEN is in workers/.dev.vars (ignored).');
