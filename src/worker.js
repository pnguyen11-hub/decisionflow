import { prepareRun } from './cache.js';
import {
  resolveProfile,
  validateOptions
} from '../public/lib/domain.js';
import {
  research
} from './research.js';
import {
  searchPlan
} from './sources.js';
import {
  tavily,
  ResearchError
} from './providers.js';
export {
  ResearchUsage
}
from './usage.js';
const json = (data, status = 200) => Response.json(data, {
  status,
  headers: {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }
});
async function authorized(value, secret) {
  if (!secret || !value || value.length > 520) return false;
  const hash = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a, b] = await Promise.all([hash(value), hash('Bearer ' + secret)]);
  const av = new Uint8Array(a),
    bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}
async function input(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ResearchError(
    'Use JSON for the research request.', 415);
  const reader = request.body?.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    body = '';
  if (!reader) throw Error('Enter comparison options.');
  while (true) {
    const {
      value,
      done
    } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      await reader.cancel();
      throw new ResearchError('The request is too large.', 413);
    }
    body += decoder.decode(value, {
      stream: true
    });
  }
  try {
    return JSON.parse(body + decoder.decode());
  } catch {
    throw Error('The request could not be read.');
  }
}
export function createWorker(provider = tavily, { getAllowance, reportReady } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname === '/api/health' && request.method === 'GET') return json({
        status: 'ok',
        backend: true
      });
      if (url.pathname === '/api/research-test') return json({
        error: 'Use the comparison workspace at /#new.'
      }, 410);
      if (url.pathname !== '/api/research') return url.pathname.startsWith('/api/') ? json({
        error: 'Route unavailable.'
      }, 404) : env.ASSETS.fetch(request);
      if (request.method !== 'POST') return json({
        error: 'POST required.'
      }, 405);
      if (request.headers.has('origin') && request.headers.get('origin') !== url.origin) return json({
        error: 'Use this site to start research.'
      }, 403);
      if (!env.DECISIONFLOW_ACCESS_CODE || !env.TAVILY_API_KEY || !env.RESEARCH_USAGE) return json({
        error: 'Live research is unavailable. You can explore the sample report.'
      }, 503);
      if (!await authorized(request.headers.get('authorization'), env.DECISIONFLOW_ACCESS_CODE)) return json({
        error: 'Check your access code.'
      }, 401);
      let options, profile, requestId;
      try {
        const body = await input(request);
        if (body?.action !== 'research' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
          throw new ResearchError('Use the final Research button to authorize this request.', 400);
        requestId = body.requestId;
        options = validateOptions(body?.options);
        profile = resolveProfile(options.map(o => o.name), body?.profile);
      } catch (e) {
        return json({
          error: e instanceof Error ? e.message : 'Check your options.'
        }, e.status || 400);
      }
      let run;
      try {
        const stub = env.RESEARCH_USAGE.get(env.RESEARCH_USAGE.idFromName('shared-v1'));
        run = await prepareRun(stub, searchPlan(options,profile), options, profile, requestId);
      } catch(e) {
        return json({error:e.status ? e.message : 'The research allowance could not be checked.', allowance:e.allowance, blockedBy:e.blockedBy}, e.status || 503);
      }
      let contacted = false;
      async function dispatch(phase, fn) {
        let charge;
        try {
          charge = await run.post('reserve',{phase,count:1});
          const result = await fn();
          contacted = true;
          return result;
        } catch(e) {
          if (charge && !e.notDispatched) contacted = true;
          if (charge && e.rejectedBeforeSearch) await run.post('refund', {charged:charge.charged});
          if (e.status && !(e instanceof ResearchError)) throw Object.assign(new ResearchError(e.message,e.status),{allowance:e.allowance});
          throw e;
        }
      }
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = data => controller.enqueue(encoder.encode(JSON.stringify(data) + '\n'));
          try {
            const report = await research({
              options,
              profile,
              ai: env.AI ? {run:(model,input) => dispatch('ai', () => env.AI.run(model,input))} : null,
              cache: run.cache,
              search: job => run.retrieve(job, j => dispatch('search', () => provider(j,env))),
              emit: event => send({
                kind: 'progress',
                ...event
              })
            });
            if (getAllowance) report.allowance = await getAllowance();
            reportReady?.(report);
            send({
              kind: 'report',
              report
            });
          } catch (e) {
            send({
              kind: 'error',
              ...(getAllowance && { allowance: await getAllowance() }),
              message: e instanceof ResearchError ? e.message :
                'The comparison could not finish. Try again later.'
            });
          } finally {
            try { await run.finish(contacted); } finally { controller.close(); }
          }
        }
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }
  };
}
export default createWorker();
