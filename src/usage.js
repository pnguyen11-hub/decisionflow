import {admit,enabled,reservePublic} from './public-access.js';
import {countExcess} from './tavily-budget.js';
import { cacheOperation } from './cache.js';
import { aiOperation } from './ai-allowance.js';
import { dailyNeuronCap } from '../public/lib/ai-budget.js';
// One named SQLite Durable Object owns all reservations, including across isolates.
// One synchronous transaction checks every limit before it charges the buckets.
export function limits(env) {
  const cap = (name, fallback) => {
    const n = Number(env[name] ?? fallback);
    return Number.isInteger(n) ? Math.min(fallback, Math.max(0, n)) : 0;
  };
  if(env.PUBLIC_RESEARCH==='on')return {month:cap('MONTHLY_SEARCH_CAP',600)};
  return {month:cap('MONTHLY_SEARCH_CAP',800),window:cap('TEN_MINUTE_RUN_CAP',3)};
}
export class ResearchUsage {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.env = env;
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS usage (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
    this.storage = ctx.storage;
  }
  async fetch(req) {
    const msg = await req.json();
    const route = new URL(req.url).pathname;
    const sql = (query, ...args) => {
      const cursor = this.sql.exec(query, ...args);
      return query.startsWith('SELECT') ? cursor.toArray() : [];
    };
    const cap=limits(this.env);
    const publicSite=this.env.PUBLIC_RESEARCH==='on';
    if(route==='/public'||route==='/public-budget'||route.startsWith('/ai-')){
      let snapshot;
      try{snapshot=JSON.parse(this.env.DECISIONFLOW_AI_ACCOUNT_SNAPSHOT||'null');}catch{}
      const ai={neuronCap:dailyNeuronCap,snapshot,publicFree:publicSite,callCap:4};
      const result=this.storage.transactionSync(()=>{
        const now=Date.now();
        if(route==='/public'&&msg.finish)return admit(sql,now,msg,cap,ai);
        if((publicSite||route.startsWith('/public'))&&!enabled(this.env)&&!['/ai-settle','/ai-release'].includes(route))
          return {ok:false,status:503,reason:'paused'};
        if(route==='/public')return admit(sql,now,msg,cap,ai);
        if(route==='/public-budget')return reservePublic(sql,now,msg,cap,ai);
        return aiOperation(sql,now,ai,route.slice(4),msg);
      });
      return Response.json(result,{status:result.ok?200:result.status||429});
    }
    if (route === '/cache') return Response.json(this.storage.transactionSync(() => cacheOperation(sql,msg)));
    if (route === '/excess') {
      this.storage.transactionSync(()=>countExcess(sql,msg));
      return Response.json({ok:true});
    }
    if (route === '/refund') {
      this.storage.transactionSync(() => {
        for (const k of msg.charged) if(/^[mdw][0-9-]+$/.test(k))sql('UPDATE usage SET n=n-1 WHERE bucket=? AND n>0', k);
      });
      return Response.json({ok:true});
    }
    const {count,phase} = msg;
    if (!['start','search','extract'].includes(phase)||!Number.isInteger(count) || count < 0 || count > 8) return Response.json({
      ok: false
    }, {
      status: 400
    });
    const now = Date.now(),
      date = new Date(now),
      day = date.toISOString().slice(0, 10),
      month = day.slice(0, 7);
    const dayEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
    const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const result = this.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM usage WHERE until_ms <= ? AND bucket NOT LIKE 'ai%'", now);
      const used = k => this.sql.exec('SELECT n FROM usage WHERE bucket=?', k).toArray()[0]?.n || 0;
      const charge = (k, n, end) => this.sql.exec(
        'INSERT INTO usage VALUES (?,?,?) ON CONFLICT(bucket) DO UPDATE SET n=n+excluded.n', k, n, end);
      const hold='pub:hold:'+msg.sessionId;
      // Require the same unexpired session for every transfer from a hold to a spend.
      if(publicSite&&(!enabled(this.env)||!used('pub:active:'+msg.sessionId)||used(hold)<count||
        (phase!=='start'&&count!==1)||dayEnd-now<=60000))return {ok:false,reason:'paused'};
      const buckets = [['m' + month, count, cap.month, monthEnd]];
      const names = ['Monthly Tavily credits'];
      // The separate private workflow retains its original start policy.
      if(!publicSite&&phase==='start'){
        const window=Math.floor(now/600000);
        buckets.push(['w'+window,1,cap.window,(window+1)*600000]);
        names.push('Comparison starts per 10 minutes');
      }
      const reasons = [];
      for (const [index, [key, need, limit, end]] of buckets.entries()) {
        const left = Math.max(0, limit - used(key));
        if (need > left) reasons.push(names[index] + ': ' + left + ' of ' + limit + ' left. This request needs ' +
          need + '. Resets at ' + new Date(end).toISOString().replace('T', ' ').replace('.000Z', ' UTC') + '.');
      }
      if (reasons.length) return { ok: false, error: reasons.join(' ') };
      const charged = [];
      for (const [k, n, , end] of buckets) {
        if (n && (phase !== 'start' || k.startsWith('w'))) {
          charge(k,n,end);
          charged.push(k);
        }
      }
      if(phase!=='start'&&count){
        // Retain daily history for reconciliation and rollback, never as a limit.
        charge('d'+day,count,dayEnd);
        charged.push('d'+day);
        if(publicSite)sql('UPDATE usage SET n=n-? WHERE bucket=?',count,hold);
      }
      return {ok:true, charged};
    });
    return Response.json(result, {
      status: result.ok ? 200 : 429
    });
  }
}
