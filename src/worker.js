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
      let options, profile;
      try {
        const body = await input(request);
        options = validateOptions(body?.options);
        profile = resolveProfile(options.map(o => o.name), body?.profile);
      } catch (e) {
        return json({
          error: e instanceof Error ? e.message : 'Check your options.'
        }, e.status || 400);
      }
      const count = searchPlan(options, profile).length;
      let ai = false;
      if (count) {
        try {
          const stub = env.RESEARCH_USAGE.get(env.RESEARCH_USAGE.idFromName('shared-v1'));
          const res = await stub.fetch('https://usage/reserve', {
            method: 'POST',
            body: JSON.stringify({
              count,
              wantAI: Boolean(env.AI)
            })
          });
          const reservation = await res.json();
          if (!res.ok) {
            if ([429, 503].includes(res.status) && typeof reservation.error === 'string')
              return json(reservation, res.status);
            throw Error();
          }
          if (reservation.ok !== true) throw Error();
          ai = reservation.ai === true;
        } catch {
          return json({
            error: 'The usage limit could not be checked. Try again later.'
          }, 503);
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
              ai: ai ? env.AI : null,
              search: job => provider(job, env),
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
            controller.close();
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
