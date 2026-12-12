// Local adapter for the same Worker used on Cloudflare. No listening socket or public route.
import {
  writeFileSync,
  renameSync
} from 'node:fs';
import path from 'node:path';
import {
  randomUUID
} from 'node:crypto';
import {
  pathToFileURL
} from 'node:url';
import {
  createWorker
} from '../src/worker.js';
import { PrivateUsage, limitMessage } from './private-usage.js';
import { readLegacyAudit, parseAccountSnapshot } from './private-ai-audit.js';
import {
  tavily, tavilyExtract, beforeDispatchFailure,
  ResearchError
} from '../src/providers.js';

const modelName = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const problem = (message, status, details = {}) => Response.json({
  error: message, ...details
}, {
  status
});

import {freeSearchBudget} from '../src/tavily-budget.js';
export {freeSearchBudget};
export async function privateResearch(body, config, {
  call = fetch,
  search = tavily,
  extract = search===tavily?(urls,env)=>tavilyExtract(urls,env,call):null,
  cacheScope = "",
  planFor,
  stats = {
    searches: 0,
    aiResponded: false
  }
} = {}) {
  if (config.DECISIONFLOW_FREE_ONLY !== '1' || !config.TAVILY_API_KEY ||
    !/^[a-f0-9]{32}$/i.test(config.CLOUDFLARE_ACCOUNT_ID || '') || !config.CLOUDFLARE_AI_TOKEN)
    return problem('Connect Tavily and Workers AI in Preview.command to start private web research.', 503);
  const ledger = new PrivateUsage(config.DECISIONFLOW_USAGE_DB,Date.now,{
    snapshot:parseAccountSnapshot(config.DECISIONFLOW_AI_ACCOUNT_SNAPSHOT),
    legacyAudit:readLegacyAudit(config.DECISIONFLOW_AI_LEGACY_AUDIT)
  });
  const localCode = randomUUID();
  const snapshotKey = 'last-free-allowance';
  const providerSnapshot = ledger.cache({op:'get', key:snapshotKey}).value || {};
  async function checkFree(count) {
    const failed = await freeSearchBudget(config, count, call, providerSnapshot);
    if (providerSnapshot.tavily) ledger.cache({op:'put', key:snapshotKey, value:providerSnapshot});
    return failed;
  }
  const getAllowance = () => ({ ...ledger.change().allowance, ...providerSnapshot });
  let payload;
  try { payload = JSON.parse(body); } catch {}
  if (payload?.action === 'allowance' && Object.keys(payload).length === 1) {
    stats.statusOnly = true;
    return Response.json({ allowance: getAllowance() });
  }
  const env = {
    TAVILY_API_KEY: config.TAVILY_API_KEY,
    DECISIONFLOW_ACCESS_CODE: localCode,
    RESEARCH_USAGE: {
      idFromName: name => name,
      get: () => ({
        async fetch(url, init) {
          const msg = JSON.parse(init.body);
          if (url.endsWith('/cache')) {
            // Controlled evaluation uses a fresh cache namespace, while sharing the real allowance ledger.
            if (cacheScope && msg.key) msg.key = cacheScope + ':' + msg.key;
            return Response.json(ledger.cache(msg));
          }
          const route=new URL(url).pathname;
          if(route.startsWith('/ai-')){
            const result=ledger.ai(route.slice(4),msg);
            if(!result.ok){
              stats.blockedBy=result.blockedBy||[];
              return problem(result.error,result.status||429,{allowance:getAllowance(),blockedBy:result.blockedBy});
            }
            return Response.json(result);
          }
          if (url.endsWith('/refund')) {
            ledger.refund(msg.charged);
            return Response.json({ok:true});
          }
          const {count,phase} = msg;
          if(!['start','search','extract'].includes(phase)||!Number.isInteger(count)||count<0||count>8)
            return problem('Invalid research credit request.',400);
          if (phase === 'start') {
            const failed = await checkFree(count);
            if (failed) return problem((await failed.json()).error, failed.status, {allowance:getAllowance()});
          }
          const needed = phase === 'start' ? {month:count,day:count,window:1} :
            {month:1,day:1};
          const start = ledger.change(needed, phase === 'start' ? {window:1} : needed);
          if (start.blocked.length) {
            stats.blockedBy = start.blocked;
            return problem(limitMessage(start, needed), 429, {allowance:getAllowance(),blockedBy:start.blocked});
          }
          return Response.json({ok:true,charged:start.charged});
        }
      })
    },
    AI: {
      async run(model, input) {
        if (model !== modelName) throw Error('Unsupported model');
        const reply = await call('https://api.cloudflare.com/client/v4/accounts/' + config.CLOUDFLARE_ACCOUNT_ID + '/ai/run/' + model, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(18000),
          headers: {
            Authorization: 'Bearer ' + config.CLOUDFLARE_AI_TOKEN,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(input)
        }).catch(error => { throw Object.assign(Error('AI could not be reached.'), {rejectedBeforeSearch:beforeDispatchFailure(error),notDispatched:beforeDispatchFailure(error)}); });
        // An error response can still report usage. Reconcile that amount
        // instead of treating a charged rejection as zero.
        const data=await reply.json().catch(()=>null);
        const n=data?.result?.usage?.neurons??data?.usage?.neurons;
        const providerNeurons=typeof n==='number'&&Number.isFinite(n)&&n>=0?n:undefined;
        if ([400,401,403,404,422,429].includes(reply.status))
          throw Object.assign(new ResearchError('Workers AI rejected the request. The sourced comparison is available.', reply.status === 429 ? 429 : 503), {rejectedBeforeSearch:providerNeurons===undefined,providerStatus:reply.status,providerNeurons});
        if (!reply.ok) throw Object.assign(new ResearchError('AI service returned HTTP '+reply.status+'.',reply.status),{providerStatus:reply.status,providerNeurons});
        if (data?.success !== true) throw Object.assign(Error('AI unavailable'),{providerNeurons});
        stats.aiResponded = true;
        return data.result;
      }
    }
  };
  const worker = createWorker(async (job, env) => {
    const results = await search(job, env);
    stats.searches++;
    return results;
  }, {
    ...(planFor?{planFor}:{}),
    extractProvider:extract?async(urls,env)=>{
      stats.extractions=(stats.extractions||0)+1;
      return extract(urls,env);
    }:null,
    async getAllowance() {
      if (stats.searches||stats.extractions) await checkFree(0);
      try { return getAllowance(); } catch { return { ...providerSnapshot }; }
    },
    recordStages(stages) {
      stats.stages=stages;
      ledger.recordReceipt(payload.requestId,{finished:new Date().toISOString(),stages,analysis:stats.analysis});
    },
    reportReady(report) {
      stats.analysis=report.analysisStatus;
      stats.reportComplete = true;
      stats.sources = report.sources.length;
      stats.matchedOptions = new Set(report.sources.map(s => s.optionId)).size;
    }
  });
  return worker.fetch(new Request('http://127.0.0.1/api/research', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + localCode, 'Content-Type': 'application/json' },
    body
  }), env);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let body = '';
    for await (const chunk of process.stdin) {
      body += chunk;
      if (Buffer.byteLength(body) > 4096) throw Error();
    }
    const stats = {
      searches: 0,
      aiResponded: false
    };
    const response = await privateResearch(body, process.env, {
      stats
    });
    process.stdout.write(JSON.stringify({
      status: response.status,
      type: response.headers.get('content-type')
    }) + '\n');
    for await (const chunk of response.body) process.stdout.write(chunk);
    // Local connection receipt contains no queries, document text or account identifiers.
    if (!stats.statusOnly && process.env.DECISIONFLOW_USAGE_DB) {
      const file = path.join(path.dirname(process.env.DECISIONFLOW_USAGE_DB), 'last-run.json');
      const temp = file + '.' + randomUUID();
      writeFileSync(temp, JSON.stringify({
        finished: new Date().toISOString(),
        httpStatus: response.status,
        ...stats
      }), {
        mode: 0o600
      });
      renameSync(temp, file);
    }
  } catch {
    process.exitCode = 1;
  }
}
