import { runtime, generate } from './runtime.mjs';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
const { mf, manifest } = await runtime({ inspectorPort: 0 });
let ws;
try {
  const inspector = await mf.getInspectorURL();
  inspector.protocol = 'http:';
  inspector.pathname = '/json';
  const targets = await (await fetch(inspector)).json();
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const value = JSON.parse(event.data);
    const pair = pending.get(value.id);
    if (pair) { pending.delete(value.id); value.error ? pair.reject(value.error) : pair.resolve(value.result); }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  await cdp('Runtime.enable');
  const baseline = await cdp('Runtime.getHeapUsage');
  console.log('Baseline', baseline);
  const results = [];
  const largest = manifest.models.reduce((a, b) => a.bytes > b.bytes ? a : b);
  for (const entry of [largest, ...manifest.models, ...manifest.models]) {
    const samples = [];
    let polling = true;
    const poll = (async () => { while (polling) {
      samples.push(await cdp('Runtime.getHeapUsage'));
      await new Promise(resolve => setTimeout(resolve, 2));
    } })();
    const request = { strategy: entry.strategy, stateSize: entry.stateSize, count: 12, seed: 1234 };
    await cdp('Profiler.enable');
    await cdp('Profiler.setSamplingInterval', { interval: 100 });
    await cdp('Profiler.start');
    const start = performance.now();
    const coldResponse = await generate(mf, request);
    const cold = await coldResponse.json();
    const coldMs = performance.now() - start;
    const { profile } = await cdp('Profiler.stop');
    const warm = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const response = await generate(mf, request);
      if (response.status !== 200) throw new Error(await response.text());
      await response.json(); warm.push(performance.now() - start);
    }
    polling = false; await poll;
    samples.push(await cdp('Runtime.getHeapUsage'));
    const nodeNames = new Map(profile.nodes.map(n => [n.id, n.callFrame.functionName]));
    let activeMicros = 0;
    for (let i = 0; i < (profile.samples?.length ?? 0); i++) {
      if (!['(idle)', '(program)'].includes(nodeNames.get(profile.samples[i]))) activeMicros += profile.timeDeltas[i];
    }
    const result = { id: entry.id, status: coldResponse.status, lines: cold.lines?.length, attempts: cold.attempts, coldMs, warmMs: warm,
      profilerActiveMsEstimate: activeMicros / 1000, samples: samples.length,
      peakUsedPlusBackingBytes: Math.max(...samples.map(s => s.usedSize + s.backingStorageSize + s.embedderHeapUsedSize)),
      peakReservedPlusBackingBytes: Math.max(...samples.map(s => s.totalSize + s.backingStorageSize + s.embedderHeapUsedSize)),
      peak: Object.fromEntries(Object.keys(baseline).map(key => [key, Math.max(...samples.map(s => s[key]))])) };
    results.push(result); console.log(JSON.stringify(result));
  }
  await writeFile(new URL('../../.local/worker-benchmark.json', import.meta.url), JSON.stringify({ baseline, results, method: 'CDP Runtime.getHeapUsage sampled every 2ms; Profiler at 100us. Local workerd, private Miniflare R2. Includes config churn, no forced GC.' }, null, 2));
} finally { ws?.close(); await mf.dispose(); }
