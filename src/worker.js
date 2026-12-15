import {enabled,human,visitor,comparisonCredits} from './public-access.js';
import {freeSearchBudget} from './tavily-budget.js';
import {purchaseConditions,purchaseProfiles,performanceFocuses,focusFor,purchaseTarget,researchTopics} from '../public/lib/research-plan.js';
import {checkAnalysis,model as analysisModel} from './analysis.js';
import {maxRequestBytes} from '../public/lib/ai-budget.js';
import { prepareRun } from './cache.js';
import { reuseExtracts } from './extraction.js';
import {
  resolveProfile, criteriaFor,
  validateOptions
} from '../public/lib/domain.js';
import {
  research
} from './research.js';
import {
  searchPlan
} from './sources.js';
import {
  tavily, tavilyExtract,
  ResearchError
} from './providers.js';
import {ResearchUsage as Ledger} from './usage.js';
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
export function createWorker(provider = tavily, { publicRun, getAllowance, reportReady, recordStages,
  extractProvider = provider===tavily?tavilyExtract:null, planFor=searchPlan } = {}) {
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
      if ((!publicRun&&!env.DECISIONFLOW_ACCESS_CODE) || !env.TAVILY_API_KEY || !env.RESEARCH_USAGE) return json({
        error: 'Live research is unavailable. You can explore the sample report.'
      }, 503);
      if (!publicRun&&!await authorized(request.headers.get('authorization'), env.DECISIONFLOW_ACCESS_CODE)) return json({
        error: 'Check your access code.'
      }, 401);
      let options, profile, requestId, cacheOnly, offline, interests;
      try {
        const body = await input(request);
        offline=body?.action==='replay';
        cacheOnly=offline || body?.action==='retry-analysis';
        if ((!cacheOnly && body?.action !== 'research') || typeof body.requestId!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
          throw new ResearchError('Use the final Research button to authorize this request.', 400);
        interests=Object.fromEntries(['price','review','owner','battery','compatibility'].filter(k=>body.interests?.[k]===true).map(k=>[k,true]));
        // A replay is the same public request even if the UUID casing changes.
        requestId = publicRun ? body.requestId.toLowerCase() : body.requestId;
        options = validateOptions(body?.options);
        if(publicRun&&(cacheOnly||options.length!==2))return json({error:'Choose two options for live research.'},400);
        profile = resolveProfile(options.map(o => o.name), body?.profile);
        if(purchaseProfiles.has(profile)){
          interests.purchaseCondition=purchaseConditions.includes(body.interests?.purchaseCondition)?body.interests.purchaseCondition:'any';
          if(interests.purchaseCondition!=='any')interests.price=true;
        }
        interests.purchaseTarget=purchaseTarget(body.interests?.purchaseTarget,profile);
        interests.performanceFocus=focusFor(profile,performanceFocuses.includes(body.interests?.performanceFocus)?body.interests.performanceFocus:'daily');
        const allowed=criteriaFor(profile,options.map(o=>o.name));
        interests.priorityKeys=allowed.filter(k=>Array.isArray(body.interests?.priorityKeys)&&body.interests.priorityKeys.includes(k));
        const topics=researchTopics(body.interests?.topics);
        if(topics.length)interests.topics=topics;
        if(interests.price&&body.interests?.essentialPrice===true)interests.essentialPrice=true;
      } catch (e) {
        return json({
          error: e instanceof Error ? e.message : 'Check your options.'
        }, e.status || 400);
      }
      let run;
      try {
        const stub = publicRun?.ledger ?? env.RESEARCH_USAGE.get(env.RESEARCH_USAGE.idFromName('shared-v1'));
        if(publicRun){
          const blocked=await publicRun.begin(stub,requestId);
          if(blocked)return blocked;
        }
        run = await prepareRun(stub, planFor(options,profile,interests), options, profile, requestId, cacheOnly, !!extractProvider, reuseExtracts, !!publicRun, interests);
      } catch(e) {
        if(publicRun)return publicRun.fail('storage',503);
        return json({error:e.status ? e.message : 'The research allowance could not be checked.', allowance:e.allowance, blockedBy:e.blockedBy}, e.status || 503);
      }
      let contacted = false;
      async function dispatch(phase, fn) {
        let charge;
        try {
          charge = await run.post('reserve',{phase,count:1});
          const result = await fn(charge);
          contacted = true;
          return result;
        } catch(e) {
          if (charge && !e.notDispatched) contacted = true;
          if (charge && e.providerCredits>1) await run.post('excess',{charged:charge.charged,credits:e.providerCredits});
          else if (charge && e.rejectedBeforeSearch) await run.post('refund', {charged:charge.charged});
          if (e.status && !(e instanceof ResearchError)) throw Object.assign(new ResearchError(e.message,e.status),{allowance:e.allowance});
          throw e;
        }
      }
      const stages=[];
      let ready=false, reservation=publicRun?.reservation??null;
      const append=entry=>{stages.push(entry);recordStages?.(stages);};
      if(run.retainedSources) append({stage:'Cached evidence checkpoint',status:'reused',tavilyCredits:0,workersAICalls:0});
      async function ensureReservation(readiness) {
        if(!reservation)reservation=await run.post('ai-reserve',{
          sessionId:requestId,optionIds:options.map(o=>o.id),readiness
        });
      }
      async function releaseAnalysisSlot() {
        // Safe to repeat after a crash or failed response; only held slots
        // are released. A dispatched request retains its estimate.
        if(reservation){
          await run.post('ai-release',{sessionId:requestId});
          reservation=null;
          if(publicRun)publicRun.reservation=null;
        }
      }
      async function runAI(model,input,record,key) {
        const slot=reservation?.slots?.find(s=>s.key===key);
        if(!slot||model!==analysisModel||!Number.isInteger(input?.max_tokens)||input.max_tokens<1||input.max_tokens>slot.maxTokens||
          new TextEncoder().encode(JSON.stringify(input)).length>maxRequestBytes)
          throw Object.assign(Error('AI request exceeds the reserved stage limits.'),{notDispatched:true});
        await run.post('ai-dispatch',{sessionId:requestId,key});
        record.workersAICalls=1;record.status='awaiting provider';record.estimatedNeurons=slot.estimate;
        let result, failure, providerAttempted=false;
        try {
          recordStages?.(stages);
          providerAttempted=true;
          result=await env.AI.run(model,input);
          contacted=true;
        }catch(e){failure=e;if(providerAttempted&&!e.notDispatched)contacted=true;}
        const reported=failure?failure.providerNeurons:result?.usage?.neurons;
        const actual=Number.isFinite(reported)&&reported>=0;
        const rejected=!!failure&&!actual&&(failure.rejectedBeforeSearch||failure.notDispatched||!providerAttempted);
        const outcome=actual?'actual':rejected?'rejected':'uncertain';
        // Reconcile before analysis can consume the next slot. If SQLite fails,
        // the durable dispatched slot remains charged at the full estimate.
        const settled=await run.post('ai-settle',{sessionId:requestId,key,outcome,...(actual?{neurons:reported}:{})});
        if(actual)record.neurons=reported;
        if(rejected)record.workersAICalls=0;
        record.status=failure?(rejected?'rejected':actual?'provider reported charge':'charge unconfirmed'):'provider responded';
        recordStages?.(stages);
        if(settled.overrun)throw new ResearchError('Provider usage exceeded its reserved estimate. Live AI paused.',503);
        if(failure)throw failure;
        return result;
      }
      const ai=env.AI && {async run(model,input,detail={}) {
        const record={stage:detail.stage||'AI analysis',optionId:detail.optionId,tavilyCredits:0,workersAICalls:0};
        append(record);
        // Cached evidence retry reserves analysis stages only, and only
        // when a stage is actually missing from its saved checkpoint.
        await ensureReservation(false);
        const key=detail.stage==='Fact extraction'?'fact:'+(detail.slot||detail.optionId):
          ['Insight selection','Grounded interpretation'].includes(detail.stage)?'insights':'';
        return runAI(model,input,record,key);
      }};
      async function ensureReady() {
        if(!ready) {
          const stage={stage:'AI readiness',tavilyCredits:0,workersAICalls:0};
          append(stage);
          try {
            if(!ai) throw Error('Workers AI is not connected.');
            // Reserve the full conservative Neuron/call budget atomically,
            // before the first Tavily search or Extract request.
            await ensureReservation(true);
            await checkAnalysis({run:(model,input)=>runAI(model,input,stage,'readiness')});
            ready=true;stage.status='ready';recordStages?.(stages);
          }
          catch(e) {
            stage.status='failed';
            stage.reason=e.allowance?e.message:e.providerStatus?'Provider HTTP '+e.providerStatus:/^AI (returned|response lacked)|^Workers AI is/.test(e.message)?e.message:'Service or AI allowance unavailable';
            recordStages?.(stages);
            throw Object.assign(new ResearchError('AI readiness check failed. No search or extraction was sent. '+(e.allowance?e.message:e.status?'Service status '+e.status+'.':/^AI |^Workers AI is/.test(e.message)?e.message:'Service unavailable.'),503),{preflight:true});
          }
        }
      }
      async function fetchEvidence(job) {
        if(cacheOnly) throw new ResearchError('Cached replay cannot search.',400);
        await run.takeTavilySlot();
        await ensureReady();
        const stage={stage:job.stage,optionId:job.option.id,tavilyCredits:0,status:'not sent'};
        stages.push(stage);
        return dispatch('search',async()=>{
          stage.status='awaiting provider'; stage.tavilyCredits=null;stage.reservedCredits=1;
          recordStages?.(stages);
          try {
            const results=await provider(job,env);
            stage.status=Number.isFinite(results.credits)?'provider confirmed':'basic search completed';
            stage.tavilyCredits=results.credits ?? 1;
            recordStages?.(stages);
            return results;
          } catch(e) {
            stage.status=e.rejectedBeforeSearch?'rejected':'charge unconfirmed';
            stage.tavilyCredits=e.rejectedBeforeSearch?0:(e.providerCredits??null);
            if(e.rejectedBeforeSearch)stage.reservedCredits=0;
            if(e.searchTimeout){stage.status='timeout · charge unconfirmed';stage.reason='Credit held; no automatic retry';}
            recordStages?.(stages);
            throw e;
          }
        });
      }
      async function fetchExtract(targets) {
        if(cacheOnly||!extractProvider)throw new ResearchError('Cached replay cannot extract.',400);
        await run.takeTavilySlot();
        await ensureReady();
        const urls=[...new Set(targets.map(t=>t.url))];
        const stage={stage:'Tavily Extract',tavilyCredits:0,reservedCredits:0,urlCount:urls.length,
          optionIds:[...new Set(targets.map(t=>t.option.id))],
          targets:targets.map(t=>({url:t.url,optionId:t.option.id,missing:t.missing})),status:'not sent'};
        append(stage);
        return dispatch('extract',async charge=>{
          stage.status='awaiting provider';stage.tavilyCredits=null;stage.reservedCredits=1;recordStages?.(stages);
          try {
            const result=await extractProvider(urls,env);
            stage.succeeded=result.results.length;stage.failed=result.failed.length;
            stage.tavilyCredits=result.credits;
            if(result.confirmedNoCharge){
              await run.post('refund',{charged:charge.charged});stage.reservedCredits=0;stage.tavilyCredits=0;
            }
            // Partial successful batches can report zero now while adding to
            // the provider's rolling five-URL billing count. Keep one local credit.
            stage.status=stage.succeeded+' of '+urls.length+' URLs extracted'+
              (stage.reservedCredits?' · 1 credit reserved in local allowance':' · confirmed no charge');
            recordStages?.(stages);
            return result;
          } catch(e) {
            stage.status=e.rejectedBeforeSearch?'rejected':'charge unconfirmed';
            stage.tavilyCredits=e.rejectedBeforeSearch?0:(e.providerCredits??null);
            if(e.rejectedBeforeSearch)stage.reservedCredits=0;
            recordStages?.(stages);
            throw e;
          }
        });
      }
      const encoder = new TextEncoder();
      if(publicRun)publicRun.streaming=true;
      const stream = new ReadableStream({
        async start(controller) {
          const send = data => controller.enqueue(encoder.encode(JSON.stringify(data) + '\n'));
          try {
            const report = await research({
              options,
              profile, interests, retainedSources:run.retainedSources, retainedHits:run.retainedHits, saveEvidence:run.saveEvidence,
              recordCachedStage:entry=>{
                const find=stages.find(s=>s.stage===entry.stage&&s.optionId===entry.optionId&&s.url===entry.url);
                if(find) {Object.assign(find,entry);recordStages?.(stages);}
                else append({...entry,tavilyCredits:0,workersAICalls:0});
              },
              plan:run.jobs,allocation:run.allocation,rememberAllocation:run.rememberAllocation,ai:offline?null:ai,
              extract:cacheOnly||!extractProvider?null:fetchExtract, remainingTavily:run.remainingTavily,
              cache: run.cache,
              search: async job => { const result=await run.retrieve(job,fetchEvidence); if(job.stage==='cached evidence') stages.push({stage:job.stage,optionId:job.option.id,tavilyCredits:0}); return result; },
              emit: event => send({
                kind: 'progress',
                ...event
              })
            });
            stages.push({stage:'analysis',status:report.analysisStatus?.state || 'offline extraction',tavilyCredits:0});
            if(!publicRun)report.stages=stages;
            else publicRun.receipt('completed',stages);
            report.workersAICalls=stages.reduce((n,s)=>n+(s.workersAICalls||0),0);
            report.workersAINeurons=stages.filter(s=>s.workersAICalls).every(s=>Number.isFinite(s.neurons))?stages.reduce((n,s)=>n+(s.neurons||0),0):null;
            await releaseAnalysisSlot();
            if (getAllowance) report.allowance = await getAllowance();
            reportReady?.(report);
            send({
              kind: 'report',
              report
            });
          } catch (e) {
            if(publicRun)publicRun.receipt('failed',stages);
            await releaseAnalysisSlot();
            send({
              kind: 'error',
              ...(getAllowance && { allowance: await getAllowance() }),
              message: publicRun ? publicRun.failureMessage(e.preflight?'readiness':'processing') : e instanceof ResearchError ? e.message :
                'The comparison could not finish. Try again later.'
            });
          } finally {
            try { await releaseAnalysisSlot(); } finally {
              try { recordStages?.(stages); } finally {
                try { await run.finish(contacted); } finally { try {await publicRun?.finish();} finally {controller.close();} }
              }
            }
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
// Keep Turnstile and network identity at the edge. The shared SQLite object
// owns the research work so database calls stay local to its request.
const failures={
  security:'The browser security check failed. Refresh the page and check that Cloudflare is allowed.',
  balance:'The free search balance could not be verified. Try again in a minute.',
  search:'Live research is paused because the remaining monthly search credits cannot cover another comparison.',
  ai:'Live research is paused because the daily AI budget cannot safely cover another comparison.',
  reset:'Live research is paused briefly for the daily AI reset. Try again in a minute.',
  paused:'Live research is paused. Please try again later.',
  busy:'Another comparison is running. You can try again as soon as it finishes. Refresh to check availability.',
  duplicate:'This request has already been submitted. Check your open reports.',
  storage:'The research allowance or cache could not be opened.',
  readiness:'AI readiness failed. No new search was sent.',
  processing:'Research stopped during processing. Some usage may count.',
  service:'The research service could not complete the request.'
};
function failureMessage(stage){
  console.warn('decisionflow',stage);
  return failures[stage];
}
const fail=(stage,status=503)=>json({error:failureMessage(stage)},status);

export class ResearchUsage extends Ledger {
  async fetch(req){
    if(new URL(req.url).pathname!=='/run')return super.fetch(req);
    const env=this.env;
    const identity=req.headers.get('X-Visitor');
    if(!enabled(env)||req.method!=='POST'||!/^[a-f0-9]{64}$/.test(identity||''))return fail('security',403);
    // Only the authenticated edge route can reach this binding. Keep all
    // admission, reservation and settlement transactions on shared-v1.
    let release;
    const publicRun={
      ledger:{fetch:(url,init)=>super.fetch(new Request(url,init))},
      fail,failureMessage,
      receipt(outcome,stages){
        const ai=stages.filter(s=>s.workersAICalls);
        console.info('decisionflow',JSON.stringify({outcome,aiCalls:ai.length,
          neurons:ai.every(s=>Number.isFinite(s.neurons))?ai.reduce((n,s)=>n+s.neurons,0):null,
          credits:stages.reduce((n,s)=>n+(s.tavilyCredits||0),0),
          uncertain:stages.filter(s=>s.tavilyCredits===null&&s.reservedCredits).length}));
      },
      async begin(stub,id){
        const post=(route,data)=>stub.fetch('https://usage/'+route,{method:'POST',body:JSON.stringify(data)});
        const res=await post('public',{id,visitor:identity});
        if(!res.ok)return fail((await res.json()).reason||'storage',res.status);
        release=async()=>{
          try{
            if(this.reservation)await post('ai-release',{sessionId:id});
          }finally{await post('public',{id,finish:true});}
        };
        const snapshot={};
        const error=await freeSearchBudget(env,comparisonCredits,fetch,snapshot);
        // A verified low reading can update the ledger. Other failures must
        // never present a usable snapshot to the reservation transaction.
        const held=await post('public-budget',{id,snapshot:!error||error.status===429?snapshot:null});
        const result=await held.json();
        if(!held.ok)return fail(result.reason||'storage',held.status);
        this.reservation=result;
        if(error)return fail('balance');
      },
      async finish(){if(release)await release().catch(()=>{});}
    };
    try{
      const request=new Request(env.PUBLIC_ORIGIN+'/api/research',{method:'POST',headers:{'Content-Type':'application/json'},body:await req.text()});
      return await createWorker(tavily,{publicRun}).fetch(request,env);
    }catch{return fail('service');}
    finally{if(!publicRun.streaming)await publicRun.finish();}
  }
}
export default {
  async fetch(request,env){
    const {pathname:path,origin}=new URL(request.url);
    if(path!=='/api'&&!path.startsWith('/api/'))
      return ['GET','HEAD'].includes(request.method)?env.ASSETS.fetch(request):json({error:'Read only'},405);
    try{
      if(path==='/api/health'&&request.method==='GET'){
        const paused=reason=>json({status:'ok',liveResearch:false,...(reason&&{message:failures[reason]||failures.paused})});
        if(!enabled(env)||origin!==env.PUBLIC_ORIGIN)return paused();
        try{
          // Read local headroom only. A page view never triggers Turnstile,
          // Tavily or Workers AI, and cannot claim a comparison.
          const stub=env.RESEARCH_USAGE.get(env.RESEARCH_USAGE.idFromName('shared-v1'));
          const response=await stub.fetch('https://usage/public',{method:'POST',
            body:JSON.stringify({probe:true})});
          const check=await response.json();
          if(!response.ok||check.ok!==true)return paused(check.reason||'paused');
          return json({status:'ok',liveResearch:true,siteKey:env.TURNSTILE_SITE_KEY});
        }catch{return paused('paused');}
      }
      if(path!=='/api/research'||request.method!=='POST'||request.headers.get('origin')!==origin||
        origin!==env.PUBLIC_ORIGIN||!enabled(env)||request.headers.get('sec-fetch-site')!=='same-origin')return fail('security',403);
      const identity=await visitor(request,env);
      if(!identity||!await human(request,env).catch(()=>false))return fail('security',403);
      let body;
      try{body=await input(request);}catch(e){return json({error:'Check your comparison input.'},e.status||400);}
      const stub=env.RESEARCH_USAGE.get(env.RESEARCH_USAGE.idFromName('shared-v1'));
      return await stub.fetch('https://usage/run',{method:'POST',headers:{'X-Visitor':identity},body:JSON.stringify(body)});
    }catch{return fail('service');}
  }
};
