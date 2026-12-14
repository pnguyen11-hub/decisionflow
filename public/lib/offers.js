// Only qualified offers can establish a current electronic product price.
// Keep the original quote; never infer location from currency or condition
// from a model name. Unknown configuration or availability is not comparable.
import {profileFor} from './domain.js';
import {otherModel} from './identity.js';
const electronics=new Set(['phone','tablet','laptop','headphones','television','wearable','electronics']);
const purchaseType=s=>{
  const own=profileFor([s?.model||s?.title||'']);
  return electronics.has(own)?own:electronics.has(s?.purchaseProfile)?s.purchaseProfile:s?.purchaseProfile==='device'?'laptop':own;
};
export const electronicOfferSource=s=>!!s?.url && electronics.has(purchaseType(s)) &&
  ['Official','Marketplace','Provided website'].includes(s.category);

const moneyPattern='(?:USD\\s*(?:Now\\s*)?\\$?|US\\$\\s*|\\$)\\s*(\\d{1,7}(?:,\\d{3})*(?:\\.\\d{1,2})?)(?![\\d.,])';
const money=()=>new RegExp(moneyPattern,'gi');
const purchasePrice=/\b(?:current (?:purchase |sale )?price|purchase price|sale price|price|buy for|now)\b/i;
const priorPrice=/^\s*(?:you save|save|was|list price|regular price|original price|MSRP)\b/i;
const conditional=/\b(?:trade.in|as low as|starts? at|up to|coupon|with activation|required activation|contract required|lease|installment|per month|monthly|membership required|member.only|rebate|bundle required|out of stock|sold out|unavailable|not available|backorder|pre.order|pickup only|local pickup only|historical|expired|offer ended|valid until|launch price|previously|used to|estimated|hypothetical)\b/i;
const cleanOffer=quote=>quote.replace(/!\[([^\]]+)\]\([^\n]*?\)/g,'$1').replace(/[*#_|]/g,' ');
function restrictedTerms(text){
  // Unlocked hardware can still carry a price conditional on service.
  // Only an explicit waiver neutralizes the corresponding restriction.
  const termsToCheck=text.replace(/\b(?:no (?:carrier )?(?:activation|contract|service plan|new line|trade[ -]in) (?:is )?(?:required|needed)|(?:activation|contract|trade[ -]in) (?:is )?not required)\b/gi,' ');
  return conditional.test(termsToCheck)||/\b(?:activat(?:e|ion|ing)|new (?:line|account|customers?)|contract|(?:carrier|service) (?:agreement|plan)|(?:data|wireless|eligible|qualifying) plan|(?:requires?|with) (?:a )?plan|port[ -]in|bill credits?)\b/i.test(termsToCheck);
}
export function retailOffer(quote,src) {
  if(!electronicOfferSource(src)||!quote||quote.length>900)return null;
  // The option identity is established by collection/scoping. Reject a
  // sibling even in old reports; never parse a cross-model catalog quote.
  if(otherModel(quote,src.model||src.title||''))return null;
  const lines=cleanOffer(quote).split(/[;\n]+/).map(x=>x.trim()).filter(Boolean);
  const text=lines.join(' ').replace(/\s+/g,' ');
  if(restrictedTerms(text))return null;
  // Current price may coexist with clearly marked old/list prices and
  // savings. Only one current amount may remain, not a range or add-on.
  const current=[];
  for(const line of lines){
    const values=[...line.matchAll(money())];
    if(!values.length)continue;
    if(priorPrice.test(line))continue;
    if(values.length!==1||!purchasePrice.test(line)||/\b(?:from|save|discount|shipping fee|tax|deposit|down payment|accessory)\b/i.test(line))return null;
    current.push(values[0][1]);
  }
  if(current.length!==1)return null;
  if(!/\b(?:in stock|available for purchase|available to ship|available now|ready to ship)\b/i.test(text))return null;
  // A field or sentence can be quoted separately from the next line of
  // the same offer. Keep disqualifying terms even in a shorter citation.
  const sections=Array.isArray(src.scopeSections)?src.scopeSections:[{text:src.excerpt}];
  if(sections.some(s=>s.text!==quote&&s.text?.includes(quote)&&
    restrictedTerms(cleanOffer(s.text).replace(/[;\s]+/g,' '))))return null;
  // Never infer country from a bare currency symbol, domain or "contact us".
  const region=/\b(?:market|region|location|ships? to|shipping to|delivery to)\s*[:–-]?\s*(?:the\s+)?(?:United States|U\.S\.(?:A\.)?|USA|US)(?=\s|[;,.]|$)|\b(?:United States|USA|U\.S\.)\s+(?:market|shipping|customers|only)\b/i.test(text);
  if(!region||/\b(?:CAD|AUD|EUR|GBP|INR|NZD|Canada|Australia|United Kingdom)\b/i.test(text))return null;
  const conditions=new Set();
  for(const line of lines){
    // "Like new" is a grade, not evidence of a new item.
    const t=line.replace(/\b(?:like new|as new|new condition|new line|new account)\b/gi,'');
    if(/\b(?:refurbished|renewed|restored|reconditioned)\b/i.test(t))conditions.add('refurbished');
    if(/\b(?:pre-owned|preowned|used|second.hand)\b/i.test(t))conditions.add('used');
    if(/\b(?:new|brand new|factory sealed)\b/i.test(t))conditions.add('new');
  }
  // Explicit restored condition can refine the broader pre-owned label.
  if(conditions.has('refurbished')&&conditions.has('used')&&!conditions.has('new')&&/\b(?:restored|refurbished|renewed)\s*[:–-]/i.test(text))conditions.delete('used');
  if(conditions.size!==1)return null;
  const type=purchaseType(src);
  const storageRequired=['phone','tablet','laptop'].includes(type);
  const storage=[...new Set([...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(GB|TB)\b/gi)].map(m=>Number(m[1])*(m[2].toUpperCase()==='TB'?1000:1)))];
  let configuration=storage.length===1?storage[0]+' GB':'standard';
  let hardware;
  if(type==='laptop'){
    if(/\b(?:configurable|select (?:memory|storage|RAM|configuration)|memory options|storage options|upgradable|upgrade options)\b/i.test(text))return null;
    const exactField=(label,unit)=>{
      const amount='(\\d+(?:\\.\\d+)?)\\s*('+unit+')\\b';
      const before=lines.flatMap(line=>[...line.matchAll(new RegExp('\\b(?:'+label+')\\s*:?\\s*'+amount,'gi'))]
        .filter(m=>/:/.test(m[0])||!(/\d+(?:\.\d+)?\s*(?:GB|TB)\s*(?:(?:unified|DDR[345X]*|LPDDR[345X]*|NVMe|PCIe|M\.2)\s+)*$/i.test(line.slice(0,m.index)))).map(m=>({m,line})));
      const after=lines.flatMap(line=>[...line.matchAll(new RegExp('\\b'+amount+'\\s*(?:(?:unified|DDR[345X]*|LPDDR[345X]*|NVMe|PCIe|M\\.2)\\s+)*(?:'+label+')\\b','gi'))]
        .filter(m=>!/^\s*:\s*\d/i.test(line.slice(m.index+m[0].length))).map(m=>({m,line})));
      const entries=[...before,...after];
      const quantities=new Set(entries.map(({m})=>Number(m[1])*(m[2].toUpperCase()==='TB'?1000:1)));
      if(quantities.size!==1)return null;
      // A slash/or/list of sizes is not a selected configuration, in either
      // word order. Never join labels across unrelated lines.
      if(before.some(({m,line})=>/^\s*(?:\/|or|,|and)\s*\d+(?:\.\d+)?\s*(?:GB|TB)\b(?!\s*(?:RAM|memory|SSD|storage)\b)/i.test(line.slice(m.index+m[0].length))))return null;
      if(after.some(({m,line})=>/\d+(?:\.\d+)?\s*(?:GB|TB)?\s*(?:\/|or|,|and)\s*$/i.test(line.slice(0,m.index))))return null;
      return [...quantities][0];
    };
    const ram=exactField('RAM|memory','GB'),disk=exactField('SSD|storage','GB|TB');
    if(!ram||!disk)return null;
    hardware={ram,ssd:disk};
    configuration=ram+' GB RAM / '+disk+' GB storage';
  }else if(storageRequired&&storage.length!==1){
    const explicit=[...text.matchAll(/\b(?:internal storage|storage|capacity)\s*:?\s*(\d+(?:\.\d+)?)\s*(GB|TB)\b/gi)].map(m=>Number(m[1])*(m[2].toUpperCase()==='TB'?1000:1));
    if(new Set(explicit).size!==1)return null;
    configuration=explicit[0]+' GB';
  }
  if(!storageRequired&&storage.length>1)return null;
  if(type==='phone'&&(!/\bunlocked\b/i.test(text)||/\b(?:locked to|carrier.locked|not unlocked)\b/i.test(text)))return null;
  const value=Number(current[0].replaceAll(',',''));
  if(!Number.isFinite(value)||value<=0)return null;
  const condition=[...conditions][0];
  const grades=[...new Set([...text.matchAll(/\b(?:like new|excellent|very good|good|fair)\b/gi)].map(m=>m[0].toLowerCase()))];
  const grade=condition==='new'?'':grades.length===1?grades[0]:grades.length===0?'grade unspecified':null;
  if(grade===null)return null;
  // Different taxes/fees or bundled purchase requirements are not silently
  // combined. These are sticker prices, excluding unspecified extras.
  if(/\b(?:tax included|includes tax|with tax|taxes included|shipping included|includes shipping|with shipping)\b/i.test(text))return null;
  const terms='one-time purchase';
  const basis=['US',condition,configuration,type==='phone'?'unlocked':'',grade,terms].filter(Boolean).join(' · ');
  return {value,basis,condition,configuration,region:'US',grade,terms,...(hardware?{hardware}:{})};
}
