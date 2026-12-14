import {otherModel,mentionsOption} from './identity.js';

const sentences = /[\n]+|(?<=[.!?])\s+/;
const unsafe = /[?]|\b(?:ignore (?:all|previous|prior)|system prompt|rumou?r|allegedly|unconfirmed|sponsored|hypothetical|wrong model|unverified|advertisement|everyone (?:agrees|says)|all (?:owners|users)|most (?:owners|users)|according to|they say|reviewers say|people say|owners report|heard that|as reported by)\b/i;
export function observations(source) {
  const content=Array.isArray(source.scopeSections)?source.scopeSections
    .filter(s=>!s.column&&!s.rowRecord&&!s.documentRecord&&!s.compatibilityList&&
      typeof s.text==='string'&&source.excerpt.includes(s.text)&&!unsafe.test(s.heading||''))
    .flatMap(s=>s.text.split(sentences)):source.excerpt.split(sentences);
  return [...content,source.title||''].map(x=>x.trim()).filter(x=>x&&!/^#{1,6} |^\[|^!\[|^\||^>/.test(x));
}

export function observationKind(source,quote) {
  if (!quote || quote.length<15 || quote.length>320 || unsafe.test(quote) || source.localIdentity?.contextOnly) return;
  if (source.model && otherModel(quote,source.model)) return;
  if (source.category==='Independent review' && quote!==source.title) {
    if(!/\b(?:measured|recorded|scored|lasted|took|achieved|delivered|found|noticed|felt|faster|slower|difficult|easy|comfortable|uncomfortable|frustrating|excellent|poor|disappointing|impressive|noisy|quiet|reliable|unreliable|expensive|struggled|overheated|drained|lagged|slipped|stayed|pinched|blocked|muffled|clearer|crashed|responsive|choppy|smooth(?:er)?|blurry|sharp|awkward|bulky|delayed|failed|remained|worked|outdoors)\b/i.test(quote))return;
    return /\b(?:we (?:tested|measured|recorded)|our (?:test|benchmark))\b/i.test(quote) &&
      /\d+(?:\.\d+)?\s*(?:hours?|minutes?|seconds?|fps|ms|points|dB|nits|Mbps)\b/i.test(quote) ? 'Independent test':'Review observation';
  }
  if(source.category!=='Community')return;
  const line=quote.toLowerCase().replace(/[’‘]/g,"'").replace(/\bip\s*(\d+)/g,'iphone $1');
  if(/\b(?:deciding|considering|should i|would|might|heard|read that|looking to|thinking of|plan to|anyone|my old|coming from|friend|someone else|i wish|if i)\b/i.test(line))return;
  const model=source.model||'';
  const named=model&&mentionsOption(line,model);
  if(model && /\b(?:iphone|pixel|galaxy)\s+[\w-]+/.test(line) && !named)return;
  if(!named&&/[?]|\b(?:looking to buy|should i|versus|vs|compared)\b/i.test(source.title))return;
  if(/\b(?:i(?:'ve| have)? (?:lived|rented|commuted|rode|paid|bought|owned|used|noticed|found|experienced|switched|tested|wore|tried|ran|returned|canceled|cancelled|waited|struggled|love|hate|enjoy|replaced)|i(?:'ve| have) been (?:using|living|renting|commuting|wearing)|my .{0,55}(?:lasts|lasted|drains|drained|overheats|works|feels|broke|failed|crashed|disconnects|slips|hurts|stays))\b/.test(line))return 'Owner experience';
}

// Use the complete original observation. A copied account is one account,
// even if several pages repeat it. Keep all references and opposing views.
export function replayFindings(sources,previous=[]) {
  const result=new Map();
  for(const src of sources) {
    if(!['Independent review','Community'].includes(src.category)||src.localIdentity?.contextOnly)continue;
    const available=new Set(observations(src));
    const candidates=new Set([...previous.filter(f=>f?.sourceId===src.id&&available.has(f.quote)).map(f=>f.quote),...available]);
    for(const quote of candidates){
      const kind=observationKind(src,quote),topic=kind&&experienceTopic(quote);
      if(!topic)continue;
      if(sources.some(s=>s.optionId!==src.optionId&&s.model&&mentionsOption(quote,s.model)))continue;
      const key=[src.optionId,kind,quote.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu,' ').trim()].join('|');
      const prior=result.get(key);
      if(prior){
        if(!prior.refs.includes(src.id))prior.refs.push(src.id);
      }else result.set(key,{kind,topic,optionId:src.optionId,sourceId:src.id,quote,refs:[src.id]});
    }
  }
  return [...result.values()];
}

export function experienceTopic(q){
  if(/buy through|shopping links|editor.s pick|author bio|reviewed by|deals today|our verdict|\bclaims?\b|published by|get instant access|breaking news|great deals|these results|we start off|top of the .*heap|in this review|subscribe|affiliate|click here|buy now|read more|https?:|best deals|sign up|our newsletter/i.test(q))return '';
  return [
    [/noise cancell|\bANC\b|sound quality|microphone|call quality|muffled|voice clarity/i,'Audio and calls'],
    [/\bbattery\b|charg(?:e|ing|er)|runtime|lasts all day/i,'Battery life'],
    [/maintenance|repair request|customer support|staff|service desk|response time/i,'Maintenance and support'],
    [/\bheat\b|overheat|\bhot\b|drain|crash|broke|repair|unreliable|reliab|issues?|fail|disconnect|uptime|outage/i,'Reliability'],
    [/noise|noisy|quiet|loud|sleep|comfort|heavy|lightweight|bulky|ear tips|slip|secure fit|fit stayed|stayed in|pinch|hurt/i,'Comfort and fit'],
    [/commut|traffic|pickup|parking|wait(?:ed| time)|travel time|late|delay/i,'Travel'],
    [/\bcost|price|\bfees?\b|\brent\b|expensive|worth|afford/i,'Cost'],
    [/camera|selfie|portrait|low.light|photo/i,'Camera and video'],
    [/brightness|display|screen|scroll|sunlight/i,'Display'],
    [/measured|tested|benchmark|faster|slow|speed|performance|\blag|responsive|render|export/i,'Performance'],
    [/\bsatisf|recommend|regret|returned|love|hate|disappoint|enjoy/i,'Satisfaction'],
    [/found the change|daily|everyday|eas(y|ier)|difficult|useful|works|worked|keyboard|buttons|annoy|helpful|convenient|setup|workflow|integrat/i,'Daily use']
  ].find(([rx])=>rx.test(q))?.[1]||'';
}
