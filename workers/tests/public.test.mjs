import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { validateSession, emptySession, validateMatchReport } from '../../web/js/session.js';
const root = new URL('../../.local/public-site/', import.meta.url);
const bundle = new URL('../../.local/public-dist/public.js', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('../src/pool-manifest.json', import.meta.url), 'utf8'));

test('prepared pool covers all configurations and carries valid source evidence', async () => {
  assert.equal(Object.keys(manifest.configs).length, 144);
  let total = 0;
  for (const [config, count] of Object.entries(manifest.configs)) {
    for (let i=0; i<count; i++) {
      const batch = JSON.parse(await readFile(new URL(`_pool/${config}/${i}.json`, root)));
      const session = emptySession(); session.batches.push(batch); validateSession(session);
      batch.lines.forEach((line,j) => validateMatchReport(batch.phraseMatches[j],line));
      total += batch.lines.length;
    }
  }
  assert.equal(total,manifest.passages);
  assert.ok(total > 5000);
});

test('public Worker serves UI, streams batches, protects internal files, and limits requests', async () => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    name:'korpis', modules:true, modulesRoot:new URL('../../',import.meta.url).pathname, scriptPath:bundle.pathname, compatibilityDate:'2025-03-07',
    assets:{routerConfig:{has_user_worker:true},directory:root.pathname,binding:'ASSETS',run_worker_first:['/api/*','/health','/_pool/*']},
    ratelimits:{API_LIMIT:{namespace_id:'2901101',simple:{limit:30,period:60}}},
  }));
  const request = (path,input,extra={}) => mf.dispatchFetch(`http://localhost${path}`,{
    method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...extra},body:JSON.stringify(input)});
  try {
    const home = await mf.dispatchFetch('http://localhost/');
    assert.equal(home.status, 200);
    const html = await home.text();
    const card = new URL('https://korpis.ya1sec.workers.dev/words-bag.png');
    assert.ok(html.includes(`property="og:image" content="${card.href}"`));
    assert.ok(html.includes(`name="twitter:image" content="${card.href}"`));
    const image = await mf.dispatchFetch(card.href);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('Content-Type').split(';')[0], 'image/png');
    const png = Buffer.from(await image.arrayBuffer());
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    assert.equal((await mf.dispatchFetch('http://localhost/_pool/catalog.json')).status,404);
    assert.equal((await mf.dispatchFetch('http://localhost/api/catalog')).status,200);
    const catalog = await (await mf.dispatchFetch('http://localhost/api/catalog')).json();
    assert.equal(catalog.recipes.length,24);
    assert.equal(catalog.deployment.export,'browser');
    assert.ok(catalog.corpora.every(c=>!Object.hasOwn(c,'path')));
    const response = await request('/api/generate',{recipe:'full',strategy:'newline',stateSize:2,count:6});
    assert.equal(response.status,200);
    const batch = await response.json();
    assert.ok(batch.lines.length);
    assert.equal(batch.generationMode,'prepared-pool-v1');
    const match = await request('/api/matches',{text:batch.lines[0]});
    assert.equal(match.status,422);
    validateMatchReport(batch.phraseMatches[0],batch.lines[0]);
    assert.equal((await request('/api/matches',{text:'a freshly edited poem outside the pool'})).status,422);
    assert.equal((await request('/api/generate',{recipe:'../../etc/passwd'})).status,400);
    assert.equal((await request('/api/generate',{count:13})).status,400);
    assert.equal((await request('/api/generate',{}, {Origin:'https://elsewhere.example'})).status,403);
    assert.equal((await mf.dispatchFetch('http://localhost/api/generate')).status,405);
    assert.equal((await request('/api/generate',{text:'x'.repeat(9000)})).status,400);
    let limited = false;
    for(let i=0;i<40;i++) {
      const r = await request('/api/generate',{});
      if(r.status===429) {assert.equal(r.headers.get('Retry-After'),'60');limited=true;break;}
    }
    assert.ok(limited,'real runtime rate limiter rejects excess requests');
  } finally { await mf.dispose(); }
});
