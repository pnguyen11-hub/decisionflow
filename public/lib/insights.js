import {relevantBenchmarkGroups} from './performance.js';
import { metrics } from './domain.js';
import { practicalGap, matchingBasis } from './criteria.js';
import { otherModel, mentionsOption } from './identity.js';
import { observations, replayFindings } from './observations.js';

// Small differences stay visible in Comparison, but should not displace useful findings.
export function meaningfulDifference(key, values) {
  return practicalGap(key,Math.min(...values),Math.max(...values));
}
const battery = ['playback','streamed','web','video','listening','runtime'];
const costs = ['price','rent','monthly','upfront','deposit','trip','commute','time','ssd'];
const num = n => Number(n.toFixed(2)).toLocaleString('en-US');
const sourceIds = cells => [...new Set(cells.flatMap(c => c.claims.map(x => x.sourceId)))];

export function insightCandidates(report, interests = {}, settings = {}) {
  const candidates = [];
  const {options, rows, sources} = report;
  const all = Object.keys(rows).filter(k => options.every(o => Number.isFinite(rows[k][o.id]?.value))&&
    (k!=='price'||!options.some(o=>rows[k][o.id].priceBasis)||options.every(o=>rows[k][o.id].priceBasis&&!rows[k][o.id].priceBasis.includes('grade unspecified'))&&new Set(options.map(o=>rows[k][o.id].priceBasis)).size===1));
  const values = k => options.map(o => rows[k][o.id].value);
  const refs = keys => sourceIds(keys.flatMap(k => options.map(o => rows[k][o.id])));
  const add = (id, keys, text, limitation, priority, citations = refs(keys)) => {
    if (citations.length && citations.every(id => sources.some(s => s.id === id)))
      candidates.push({id, keys, text, limitation, priority:priority+(priority>0 && keys.some(k=>interests.priorityKeys?.includes(k))?2:0), sourceIds:citations});
  };
  const detail = k => {
    const v = values(k);
    const unit = metrics[k].unit;
    return metrics[k].label + ': ' + options.map((o,i) => o.name+' '+num(v[i])+' '+unit).join(' vs ') +
      (Math.max(...v) !== Math.min(...v) ? ' (difference '+num(Math.max(...v)-Math.min(...v))+' '+unit+')' : '');
  };
  // Processor identity and measured performance are different facts.
  // A faster chip is never inferred from its name or release year.
  if(interests.review) {
    const paired=relevantBenchmarkGroups(report,interests);
    if(paired.length) {
      const g=paired[0],focus=interests.performanceFocus||'daily';
      add(focus==='daily'?'processor-performance':'workload-performance',[],g[0].test+': '+options.map(o=>{const m=g.find(x=>x.optionId===o.id);return o.name+' '+num(m.value)+' '+m.unit;}).join(' vs ')+'.',
        'Same publisher, test version and recorded method. '+(focus==='productivity'&&/Geekbench/i.test(g[0].test)?'CPU performance proxy only; not proof of app productivity or compatibility.':'These results describe this workload, not every task.'),10,g.map(m=>m.sourceId));
    }else if(!interests.performanceFocus||interests.performanceFocus==='daily'){
      const chips=options.map(o=>{
        for(const s of sources.filter(s=>s.optionId===o.id&&s.category==='Official').sort((a,b)=>Number(b.documentType==='support specification')-Number(a.documentType==='support specification'))){
          for(const part of s.scopeSections||[]){
            if(!/^(?:#{1,6}\s+)?(?:chip|processor|CPU)\s*$/i.test(part.heading))continue;
            const q=part.text.split('\n').map(l=>l.trim()).find(l=>l.length>=4&&l.length<=100&&
              /\b(?:chip|processor|CPU|Bionic|Snapdragon|Tensor|Ryzen|Core)\b/i.test(l)&&!/\b(?:up to|faster|slower|generation|core CPU|cores|speed|GHz|boost|performance)\b/i.test(l));
            if(q&&!otherModel(q,o.name)&&s.excerpt.includes(q))return {s,q};
          }
        }
      });
      if(chips.every(Boolean)&&new Set(chips.map(c=>c.q)).size>1)add('processor-identity',[],
        options.map((o,i)=>o.name+' — '+chips[i].q.replace(/^[-*]\s*/,'')).join('; ')+'.',
        'Official processor names only. No comparable measured processor performance is verified.',7,chips.map(c=>c.s.id));
    }
  }
  const laptop=report.profile==='laptop'||options.some(o=>/\b(?:macbook|laptop|thinkpad|chromebook)\b/i.test(o.name));
  const batteryKeys = all.filter(k => battery.includes(k) && !(laptop&&['web','video'].includes(k)) && meaningfulDifference(k, values(k)));
  if(interests.battery&&laptop){
    const g=relevantBenchmarkGroups(report,{performanceFocus:'battery'})[0];
    if(g)add('battery-test',[],g[0].test+': '+options.map(o=>{const m=g.find(x=>x.optionId===o.id);return o.name+' '+num(m.value)+' '+m.unit;}).join(' vs ')+'.','Same independent method; actual runtime depends on workload.',9,g.map(m=>m.sourceId));
  }
  if (batteryKeys.length) add('battery',batteryKeys,
    batteryKeys.map(detail).join('. ')+'. These ratings may matter away from a charger.',
    'Published battery ratings use specified test conditions. Everyday use can differ.',8);
  const equal = all.filter(k => !costs.includes(k) && !battery.includes(k) && new Set(values(k)).size===1);
  if (equal.length) add('basics',equal,equal.map(k=>metrics[k].label+' '+num(values(k)[0])+' '+metrics[k].unit).join(', ')+
    ' are the same across the options. These figures alone give little reason to pay more.',
    'Equal measurements do not establish equal quality or performance.',5);
  for (const k of all.filter(k=>!equal.includes(k)&&!battery.includes(k))) {
    if(['rent','monthly','upfront','trip','commute','time'].includes(k)&&!matchingBasis(report,settings,k)){
      const instruction=k==='rent'?'Confirm the same room type, occupancy and lease dates.':
        ['commute','trip'].includes(k)?'Confirm the same route, time and travel conditions.':'Confirm the same terms and period.';
      add(k,[k],options.map((o,i)=>o.name+' lists '+num(values(k)[i])+' '+metrics[k].unit).join('. ')+'.',
        instruction+' A difference has not been calculated.',3);
      continue;
    }
    const significant = meaningfulDifference(k,values(k));
    if (Math.max(...values(k))===Math.min(...values(k))) continue;
    add(['grams','weight'].includes(k)?'weight':k,[k],detail(k)+'.',
      costs.includes(k)?'Confirm equivalent configurations, terms or test conditions before comparing value.':metrics[k].basis+'.',
      significant?(costs.includes(k)?4:6):0);
  }
  // Exact attributed review statements can explain capabilities beyond the numeric catalog.
  // Limit to a short model-specific sentence from each option.
  const dailyUse=/\b(?:everyday|daily (?:use|driver)|in general use|real world|web browsing|battery life|full day|entire day|heavy use|low.light|noise cancellation|ease of use)\b/i;
  const relevance=q=>dailyUse.test(q)&&(interests.review||interests.priorityKeys?.length)?5:
    /does not (?:meet|support)|compatib(?:le|ility)/i.test(q)?3:/chip|processor|capabilit/i.test(q)?2:1;
  const review = options.flatMap(o => sources.filter(s => s.optionId===o.id &&
    ['Independent review','Other source','Official'].includes(s.category) && /review|specification/i.test(s.title))
    .flatMap(s => observations(s).filter(q=>q!==s.title && !/^#|^\|/.test(q) && q.length>=45 && q.length<=280 &&
      (/\b(?:does not (?:meet|support)|compatib(?:le|ility)|chip|processor|features|limitations|capabilit(?:y|ies)|keyboard|noise cancellation)\b/i.test(q) || dailyUse.test(q)) &&
      !/[?]|ignore (?:all|previous)|system prompt|rumou?r|unconfirmed/i.test(q) &&
      !otherModel(q,o.name) &&
      (!s.scopeSections || (mentionsOption(q,o.name) && !/\b(?:pro variants|other models|other options)\b/i.test(q)))).map(quote=>({s,quote}))).sort((a,b)=>relevance(b.quote)-relevance(a.quote)).slice(0,1));
  if (review.length) add('features',[],review.map(({s,quote})=>options.find(o=>o.id===s.optionId).name+
    ' — '+quote).join(' '),'Publisher-reported observations. No comparable performance advantage is established by these statements alone.',
    interests.review?7:5,review.map(({s})=>s.id));
  const accounts = replayFindings(sources).filter(f=>f.kind==='Owner experience');
  const owners=options.map(o=>accounts.find(f=>f.optionId===o.id)).filter(Boolean);
  if (owners.length) add('owners',[],owners.slice(0,2).map(f=>options.find(o=>o.id===f.optionId)?.name+
    ' — '+f.quote).join(' '),'Individual accounts; these do not establish overall reliability or satisfaction.',interests.owner?3:1,
    owners.slice(0,2).map(f=>f.sourceId));
  return candidates;
}

// The model may order checked candidates; it cannot write claims. Higher-priority
// material differences cannot be displaced by weak observations.
export function selectInsights(candidates, order=[], weights={}) {
  const importance=c=>Math.max(0,...c.keys.map(k=>weights[k]??3));
  const rank=c=>c.priority+Math.max(0,importance(c)-3);
  return [...candidates].filter(c=>c.priority>0 && (!c.keys.length || !c.keys.every(k=>weights[k]===0)))
    .sort((a,b)=>Number(['processor-performance','workload-performance'].includes(b.id))-Number(['processor-performance','workload-performance'].includes(a.id)) || Number(rank(b)>=5)-Number(rank(a)>=5) || (importance(b)>3?importance(b):0)-(importance(a)>3?importance(a):0) ||
      (order.includes(a.id)?order.indexOf(a.id):999)-(order.includes(b.id)?order.indexOf(b.id):999) || rank(b)-rank(a))
    .slice(0,3);
}
