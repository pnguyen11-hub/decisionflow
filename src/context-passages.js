// Context can point a reader to evidence. It never supplies a score or a model-written claim.
import {sourceQuotes,scopeForQuote} from '../public/lib/evidence.js';

export const contextKinds=['Estimate','Range','Configuration','Observation','Context'];
const unsafe=/ignore (?:all |previous |prior )?instructions|system prompt|prompt injection|javascript:|<!--|https?:\/\/|\]\(|^\s*[#!]|subscribe now|accept cookies|more buying choices|join prime|add to cart/i;
const words=text=>new Set(String(text).toLowerCase().match(/[a-z0-9]{3,}/g)||[]);

export function contextPassages(sources,option,existing,priorities){
  const used=new Set(existing.map(p=>p.quote));
  const terms=words([option.name,...priorities].join(' '));
  const specialist=/\b(?:medical transportation|patient transport|non.emergency medical|NEMT)\b/i;
  const pools=sources.filter(s=>s.optionId===option.id&&(!specialist.test(s.title)||specialist.test([option.name,...priorities].join(' ')))).map(s=>{
    return sourceQuotes(s).filter(q=>(q.length>=20||/\p{L}.*\d|\d.*\p{L}/u.test(q))&&q.length<=480&&!unsafe.test(q)&&
      !used.has(q)&&s.excerpt.includes(q)&&(!Array.isArray(s.scopeSections)||scopeForQuote(s,q)))
      .map(quote=>{
        const section=scopeForQuote(s,quote);
        // A verbatim shared column carries several values. Only a typed
        // field parser may read one, never a free-standing context note.
        if(section?.column||section?.rowRecord)return null;
        const overlap=[...words(quote)].filter(w=>terms.has(w)).length;
        const rank=overlap+2*Number(/\d/.test(quote))+2*Number(/\b(?:per|includes?|depends|from|between|estimated?|offers?|available|requires?)\b/i.test(quote));
        return {quote,rank,context:[s.title,section?.heading].filter(Boolean).join(' / ').slice(0,200),sourceId:s.id,optionId:option.id,category:s.category};
      }).filter(Boolean).sort((a,b)=>b.rank-a.rank);
  });
  const result=[];
  let length=0;
  for(let round=0;round<3;round++)for(const pool of pools){
    const p=pool.find(p=>!used.has(p.quote)&&length+p.quote.length+p.context.length<=3200);
    if(!p||result.length>=12)continue;
    used.add(p.quote);length+=p.quote.length+p.context.length;
    result.push({...p,id:'C'+(result.length+1),candidate:true});
  }
  return result;
}

export function passageKind(quote){
  if(/(?:\d[\d,.]*\s*(?:–|-|to|and)\s*\$?\d|\bbetween \d+(?:\.\d+)? \w+ and \d|\branges? (?:from|between)\b)/i.test(quote))return 'Range';
  if(/\b(?:estimat(?:e|ed|es)|typically|average|approximately)\b/i.test(quote))return 'Estimate';
  if(/\b(?:configuration|configured|options|depending on|available with)\b/i.test(quote))return 'Configuration';
  return 'Context';
}

// Use a few clearly qualified excerpts if the provider has no usable notes.
// Keep the original source scope, including on pages about a different offer.
export function localNotes(passages){
  return passages.filter(p=>p.candidate&&(passageKind(p.quote)!=='Context'||/\b(?:located at|includes?|offers?|provides?)\b/i.test(p.quote))&&!p.quote.includes('?'))
    .sort((a,b)=>Number(passageKind(b.quote)!=='Context')-Number(passageKind(a.quote)!=='Context')||b.rank-a.rank).slice(0,3).map(p=>({key:passageKind(p.quote),evidenceId:p.id}));
}

export function checkedNotes(raw,passages,sources,option){
  const notes=[];
  for(const f of raw?.facts||[]){
    const p=passages.find(p=>p.id===f.evidenceId&&p.optionId===option.id);
    const s=p&&sources.find(s=>s.id===p.sourceId&&s.optionId===option.id);
    if(!s||!contextKinds.includes(f.key)||unsafe.test(p.quote)||!sourceQuotes(s).includes(p.quote)||scopeForQuote(s,p.quote)?.column||
      notes.some(n=>n.quote===p.quote))continue;
    // A context-only identity establishes a reading lead, never an option-level claim.
    const supportedKind=passageKind(p.quote);
    const kind=f.key===supportedKind?supportedKind:'Context';
    notes.push({kind,scope:s.localIdentity?.contextOnly?'related source only':'source excerpt',quote:p.quote,sourceId:s.id,optionId:option.id});
  }
  return notes;
}
