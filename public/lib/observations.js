import {otherModel,mentionsOption} from './identity.js';
const sentences = /[;\n]+|(?<=[.!?])\s+/;
export function observations(source) {
  const content=Array.isArray(source.scopeSections)?source.scopeSections.filter(s=>!s.column).flatMap(s=>s.text.split(sentences)):source.excerpt.split(sentences);
  return [...content, source.title || ''].map(x=>x.trim()).filter(x=>!/^#{1,6} |^\[|^!\[|^\|/.test(x));
}
export function observationKind(source,quote) {
  if (!quote || quote.length<15 || quote.length>280 || /[?]|\b(?:ignore (?:all|previous)|system prompt|rumou?r|allegedly|unconfirmed)\b/i.test(quote)) return;
  if (source.model && otherModel(quote,source.model)) return;
  if (source.category==='Independent review' && quote!==source.title) {
    if(!/\b(?:measured|recorded|scored|lasted|took|achieved|delivered|found|noticed|felt|faster|slower|difficult|easy|comfortable|uncomfortable|frustrating|excellent|poor|disappointing|impressive|noisy|quiet|reliable|expensive|struggled|overheated|drained|lagged)\b/i.test(quote))return;
    return /\b(?:we (?:tested|measured|recorded)|our (?:test|benchmark))\b/i.test(quote) && /\d/.test(quote) ? 'Independent test':'Review observation';
  }
  if(source.category!=='Community') return;
  const line=quote.toLowerCase().replace(/[’‘]/g,"'").replace(/\bip\s*(\d+)/g,'iphone $1');
  if(/\b(?:deciding|considering|should i|would|might|heard|read that|looking to|thinking of|plan to|anyone|my old|coming from)\b/i.test(line)) return;
  const model=(source.model||'').toLowerCase();
  const named=model && line.includes(model);
  if(model && /\b(?:iphone|pixel|galaxy)\s+[\w-]+/.test(line) && !named) return;
  if(!named && /[?]|\b(?:looking to buy|should i)\b/i.test(source.title)) return;
  if(/\b(?:i(?:'ve| have)? (?:lived|rented|commuted|rode|paid|bought|owned|used|noticed|found|experienced|switched|tested)|i(?:'ve| have) been (?:using|living|renting|commuting)|my .{0,36}(?:lasts|drains|overheats|works|feels))\b/.test(line)) return 'Owner experience';
}

export function replayFindings(sources, previous = []) {
  const result = [];
  for (const src of sources) {
    if(src.localIdentity?.contextOnly)continue;
    const available = observations(src);
    const candidates = [...new Set([...previous.filter(f=>f?.sourceId===src.id).map(f=>f.quote), ...available])];
    const accepted = candidates.filter(q=>available.includes(q)).map(quote=>({
      kind:observationKind(src,quote), optionId:src.optionId, sourceId:src.id, quote
    })).filter(f=>f.kind && experienceTopic(f.quote));
    const relevance=f=>Number(/daily|everyday|difficult|problem|issues?|comfortable|annoy|easy|battery|noise|fees/i.test(f.quote))*4+Number(f.kind==='Independent test')*10+
      Number(!!src.scopeSections && mentionsOption(f.quote,src.model||'') &&
      /\b(?:full day|entire day|real world|battery life|performance|daily use|test)\b/i.test(f.quote))*2;
    accepted.sort((a,b)=>relevance(b)-relevance(a));
    result.push(...accepted.slice(0,2));
  }
  return result;
}

// Use a complete, attributed sentence. Never infer sentiment or prevalence.
export function experienceTopic(q){
  if(/buy through|shopping links|editor.s pick|author bio|reviewed by|deals today|our verdict|\bclaims?\b|published by|get instant access|breaking news|great deals|these results|we start off|top of the .*heap|in this review|subscribe|affiliate|click here|buy now|read more|https?:|best deals|sign up|our newsletter/i.test(q))return '';
  return [
    [/noise cancell|\bANC\b|sound quality|microphone|call quality/i,'Audio and calls'],
    [/battery|charg|runtime|lasts all day/i,'Battery life'],
    [/heat|hot|drain|crash|broke|repair|delay|unreliable|reliab|issues?|fail|disconnect/i,'Reliability'],
    [/noise|quiet|loud|sleep|comfort|heavy|lightweight|bulky/i,'Comfort'],
    [/customer support|maintenance|staff|service|response time/i,'Service'],
    [/commut|traffic|pickup|parking|wait time|travel time/i,'Travel'],
    [/cost|price|fees?|rent|expensive|worth|afford/i,'Cost'],
    [/measured|tested|benchmark|faster|slow|speed|performance|lag|responsive/i,'Performance'],
    [/found the change|daily|everyday|eas(y|ier)|difficult|useful|works|camera|screen|keyboard|buttons|annoy|love|hate|disappoint|enjoy|helpful|convenient/i,'Daily use']
  ].find(([rx])=>rx.test(q))?.[1]||'';
}
