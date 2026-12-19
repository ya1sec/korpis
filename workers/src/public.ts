import pool from './pool-manifest.json';
interface Env {
  ASSETS: Fetcher;
  API_LIMIT: RateLimit;
}
const configs: Record<string, number> = pool.configs;
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function body(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') throw new Error('Use application/json.');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing request.');
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) throw new Error('Request too large.');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const input = JSON.parse(new TextDecoder().decode(bytes));
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid request.');
  return input;
}
async function asset(env: Env, path: string) {
  const result = await env.ASSETS.fetch(new Request(`https://assets.invalid/_pool/${path}`));
  if (!result.ok) return json({ error: 'Prepared material is unavailable. Try another setting.' }, 503);
  return new Response(result.body, {headers: {'Content-Type': 'application/json', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}});
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/_pool/')) return json({error:'Not found.'}, 404);
    if (url.pathname === '/health') return json({ok:true, generation:'prepared-pool-v1'});
    if (url.pathname === '/api/catalog' && request.method === 'GET') return asset(env, 'catalog.json');
    if (!['/api/generate', '/api/matches'].includes(url.pathname)) return json({error:'Not found.'}, 404);
    if (request.method !== 'POST') return json({error:'Use POST.'}, 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({error:'Use the Korpis site to draw material.'}, 403);
    // Cloudflare supplies this header. Limits are approximate per IP, per location,
    // not a global/account-wide quota or a billing guarantee.
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    if (!(await env.API_LIMIT.limit({key:ip})).success) {
      const response = json({error:'A little pause. Try again in a minute; your poem is safe.'}, 429);
      response.headers.set('Retry-After', '60');
      return response;
    }
    let input;
    try { input = await body(request); }
    catch (error) { return json({error: error instanceof Error ? error.message : 'Invalid request.'}, 400); }
    if (url.pathname === '/api/matches') {
      return json({error:'Prepared source matches are included with each passage. Edited text is not searched.'},422);
    }
    const {recipe = 'full', strategy = 'newline', stateSize = 2, count = 6} = input;
    if (typeof recipe !== 'string' || typeof strategy !== 'string' || !Number.isInteger(stateSize) || count !== 6) return json({error:'Choose a valid source, strategy, and context size. Batches contain six passages.'},400);
    const key = `${recipe}/${strategy}/${stateSize}`;
    const available = Object.hasOwn(configs,key) ? configs[key] : 0;
    if (!available) return json({error:'Choose an available source and context size.'},400);
    const draw = crypto.getRandomValues(new Uint32Array(1))[0] % available;
    // Stream a small prebuilt batch: no model loading, sampling, or corpus scans.
    return asset(env, `${key}/${draw}.json`);
  },
};
