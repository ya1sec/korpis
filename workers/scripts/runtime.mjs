import { randomBytes } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFile } from 'node:fs/promises';
export const artifactDir = new URL('../../.local/worker-models/', import.meta.url);
export const bundle = new URL('../../.local/worker-dist/index.js', import.meta.url);
export const token = randomBytes(32).toString('hex');
export async function runtime(options = {}) {
  const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, modulesRoot: new URL('../../', import.meta.url).pathname, scriptPath: bundle.pathname,
    compatibilityDate: '2025-03-07', compatibilityFlags: ['nodejs_compat'],
    r2Buckets: ['MODELS'], bindings: { API_TOKEN: token, MODEL_MANIFEST: config.vars.MODEL_MANIFEST },
    ...options }));
  await mf.ready;
  const bucket = await mf.getR2Bucket('MODELS');
  const manifest = JSON.parse(await readFile(new URL('manifest.json', artifactDir), 'utf8'));
  await bucket.put(config.vars.MODEL_MANIFEST, await readFile(new URL('manifest.json', artifactDir)));
  for (const entry of manifest.models) await bucket.put(entry.key, await readFile(new URL(entry.file, artifactDir)));
  return { mf, bucket, manifest };
}
export const generate = (mf, input = {}, init = {}) => mf.dispatchFetch('http://localhost/api/generate', {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ seed: 1234, ...input }), ...init,
});
