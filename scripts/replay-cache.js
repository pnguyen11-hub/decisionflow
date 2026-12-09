// Read-only replay. This entry point has no provider adapters or account credentials.
import {DatabaseSync} from 'node:sqlite';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {previousPlan,searchPlan} from '../public/lib/research-plan.js';
import {validateOptions,profileFor} from '../public/lib/domain.js';
import {digest} from '../src/cache.js';
import {research} from '../src/research.js';
globalThis.fetch=()=>{throw Error('Network disabled during replay');};
const options=validateOptions(process.argv.slice(2).map(name=>({name})));
const profile=profileFor(options.map(o=>o.name));
const db=new DatabaseSync(process.env.DECISIONFLOW_USAGE_DB || join(homedir(),'.decisionflow-private','usage.sqlite'),{readOnly:true});
const hits=new Map(), plan=[];
try {
  const read=db.prepare('SELECT v FROM research_cache WHERE k=?');
  for(const job of [...previousPlan(options,profile),...searchPlan(options,profile)]) {
    const key=await digest(['basic-full-v2',job.query,job.domains]);
    const row=read.get('data:'+key) || read.get('data:'+await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]));
    if(row && !hits.has(job.query)) { hits.set(job.query,JSON.parse(row.v));plan.push({...job,stage:'offline replay'}); }
  }
} finally {db.close();}
if(!plan.length) throw Error('No saved search results for these option names.');
const report=await research({options,profile,plan,search:async j=>hits.get(j.query)});
console.log(JSON.stringify({...report,cachedSearches:hits.size,replay:true,tavilyCredits:0,workersAICalls:0},null,2));
