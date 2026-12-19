import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
const root = new URL('../../', import.meta.url);
const mf = new Miniflare(convertV4MiniflareOptions({name:'korpis',modules:true,
  modulesRoot:root.pathname,scriptPath:new URL('.local/public-dist/public.js',root).pathname,
  compatibilityDate:'2025-03-07',port:8788,
  assets:{directory:new URL('.local/public-site',root).pathname,binding:'ASSETS',
    routerConfig:{has_user_worker:true},run_worker_first:['/api/*','/health','/_pool/*']},
  ratelimits:{API_LIMIT:{namespace_id:'2901101',simple:{limit:30,period:60}}},
}));
console.log(`Public app preview: ${await mf.ready}`);
process.on('SIGINT',async()=>{await mf.dispose();process.exit(0);});
