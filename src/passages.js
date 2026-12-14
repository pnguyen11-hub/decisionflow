import {namedRowTable} from '../public/lib/spec-tables.js';
import {documentRecords} from '../public/lib/document-records.js';
import {matchesOption,mentionsOption,otherModel,normalizedModel} from '../public/lib/identity.js';

// Work with the original Markdown. A heading or a named table column is an
// identity boundary, not merely a keyword. Never infer an unlabeled column
// from its position on a flattened comparison page.
const headingText=line=>line.trim().replace(/^#{1,6}\s+/,'').replace(/^\*\*|\*\*$/g,'').replace(/\[\d+\]\(#[^)]+\)/g,'').trim();
const cleanName=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
const namesFor=(option,settings={})=>[option.name,...(settings.identityNames||[])];
const matched=(text,option,settings)=>namesFor(option,settings).some(n=>matchesOption(text,n));
const mentioned=(text,option,settings)=>namesFor(option,settings).some(n=>mentionsOption(text,n));
const exactLabel=(text,option,settings)=>namesFor(option,settings).some(n=>normalizedModel(text)===normalizedModel(n));
const noise=/^(?:[-*]\s*)?(?:\d+\.\s*)?\[.*?\]\([^)]*\)\s*$|^!\[|^\s*(?:advertisement|sponsored|share this|sign up|subscribe|cookie settings|skip to content|jump to|\d+ votes?,?\s*\d+ comments?)\b/i;
const endSection=/^(?:related (?:products|articles|posts)|compare (?:all |our )?models|which .{0,80} is right for you|you may also like|more from|similar products|footnotes|advertisements?|sponsored|navigation|shop (?:all|by)|recommended products|(?:[a-z]+ )?footer|popular products|explore the lineup|other plans|other properties)\b/i;
const plainSection=/^(?:capacity|storage(?: options)?|memory|system memory|RAM|SSD|software compatibility|supported operating systems|size and weight|weight and dimensions|display|power and battery|battery(?: life)?|camera|chip|processor|video playback|audio playback|charging|features|finish|specifications|technical specifications|pricing|plans|floor plans|terms|lease|safety|sensors|operating system|accessibility|privacy)(?:\d+)?$/i;
// Some Markdown extractors flatten headings into plain, isolated title-case
// lines. Treat those as boundaries without knowing the brand or product.
const titleLine=(line,heading,previous,next)=>!/^[-*|#]/.test(line)&&!previous?.trim()&&!next?.trim()&&
  heading.length>=3&&heading.length<=64&&/^[A-Z][\w-]*(?: (?:[A-Z][\w-]*|and|or|of|the|for|with|in|to|&))*$/.test(heading);

const injection=/\b(?:ignore (?:all |previous )?instructions|system prompt|prompt injection)\b/i;
const comparisons=/\b(?:vs\.?|versus|compare|comparison|compared to|convert(?:ed)? to|imitat(?:ion|e)|replica)\b/i;

function foreign(text,option,options) {
  const macFamily=option.name.match(/\bMacBook\s+(Air|Pro)\b/i)?.[1]?.toLowerCase();
  if(macFamily && [...text.matchAll(/\bMacBook\s+(Air|Pro)\b/gi)].some(m=>m[1].toLowerCase()!==macFamily))return true;
  return otherModel(text,option.name)||options.some(o=>o.id!==option.id && mentionsOption(text,o.name));
}
const modelLabel=(line,option,options,settings)=>{
  const text=headingText(line);
  if(exactLabel(text,option,settings)) return 'target';
  if(options.some(o=>o.id!==option.id && cleanName(text)===cleanName(o.name))) return 'other';
  if (text.length<=80 && !/[.!?;:]/.test(text) && foreign(text,option,options)) return 'other';
  return null;
};
const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());

// Preserve actual text and original heading/anchor. Only explicit, unique
// column labels may select a value in a table shared by multiple options.
function namedTable(lines,option,settings) {
  if(lines.length<3) return [];
  const headers=cells(lines[0]), indexes=headers.map((h,i)=>exactLabel(headingText(h),option,settings)?i:-1).filter(i=>i>0);
  if(indexes.length!==1||cells(lines[1]).length!==headers.length||
    !cells(lines[1]).every(x=>/^:?-+:?$/.test(x))||!headers.slice(1).every(Boolean))return [];
  return lines.slice(2).filter(r=>cells(r).length===headers.length&&cells(r)[indexes[0]]).map(row=>({text:lines[0]+'\n'+lines[1]+'\n'+row, column:indexes[0]}));
}

export function namedRows(item,option,settings={}){
  const raw=String(item.raw_content||item.content||'').slice(0,40000);
  if(injection.test(raw))return [];
  const lines=raw.split(/\r?\n/),out=[];
  for(let i=0;i<lines.length;i++){
    if(!lines[i].trim().startsWith('|'))continue;
    let j=i+1;while(j<lines.length&&lines[j].trim().startsWith('|'))j++;
    out.push(...namedRowTable(lines.slice(i,j).map(x=>x.trim()),namesFor(option,settings),normalizedModel));i=j-1;
  }
  return out.filter(r=>!foreign(r.text.split('\n').at(-1),option,[option]));
}
// Search metadata can be stale after a redirect. Inspect the actual root
// heading and require a real option-specific section or named table if the
// document no longer identifies the option. A menu mention is not identity.
export function contentIdentity(item,option,settings={}) {
  const {extracted=false}=settings;
  const raw=typeof item.raw_content==='string'&&item.raw_content.trim()?item.raw_content:item.content;
  if(typeof raw!=='string'||!raw.trim())return {ok:false,reason:'No page content'};
  const lines=raw.slice(0,40000).split(/\r?\n/).filter(l=>!noise.test(l.trim()));
  if(lines.slice(0,12).some(l=>/^(?:#{1,6}\s*)?(?:404(?: not found)?|page not found|this page (?:has moved|is out of date)|we (?:couldn't|could not) find (?:that|this) page)\b/i.test(l.trim())))
    return {ok:false,reason:'Page content reports a missing, moved or outdated page'};
  const root=lines.find(l=>/^#\s+/.test(l.trim()));
  const scoped=(settings.allowNamedRows&&namedRows(item,option,settings).length>0)||lines.some(l=>/^(?:#{1,6}\s+|\*\*)/.test(l.trim())&&
    matched(headingText(l),option,settings)&&!endSection.test(headingText(l))) ||
    lines.some((l,i)=>l.trim().startsWith('|')&&i+1<lines.length&&
      namedTable([l.trim(),lines[i+1].trim(),lines[i+2]?.trim()||''],option,settings).length>0);
  const namedComparison=root&&comparisons.test(root)&&mentioned(root,option,settings)&&
    lines.some(l=>!l.startsWith('#')&&l.split(/(?<=[.!?])\s+/).some(q=>
      mentioned(q,option,settings)&&!otherModel(q,option.name)&&!comparisons.test(q)));
  if(root&&otherModel(headingText(root),option.name)&&!scoped&&!namedComparison)return {ok:false,reason:'Page heading identifies a different model or variant'};
  if(root&&!mentioned(headingText(root),option,settings)&&!matched(headingText(root),option,settings)&&!scoped)
    return {ok:false,reason:'Page heading does not identify the requested option'};
  if(extracted&&!root&&!scoped&&!lines.slice(0,12).some(l=>!endSection.test(headingText(l))&&
      (matched(headingText(l),option,settings)||mentioned(l,option,settings))))
    return {ok:false,reason:'Extracted content does not identify the requested option'};
  return {ok:true};
}

export function scopeSource(item,option,options=[option],settings={}) {
  if(!contentIdentity(item,option,settings).ok)return [];
  const title=item.title||'';
  const rowSections=settings.allowNamedRows?namedRows(item,option,settings):[];
  if(!mentioned(title,option,settings) && !matched(title,option,settings)) return rowSections.map(r=>({heading:'',anchor:'',...r}));
  const singleTitle=matched(title,option,settings)&&!foreign(title,option,options)&&!comparisons.test(title);
  if(/\b(?:case|cover|protector|accessories|replacement battery)\s+(?:for|compatible with)\b/i.test(title)) return [];
  const raw=typeof item.raw_content==='string'&&item.raw_content.trim()?item.raw_content:item.content;
  if(typeof raw!=='string'||injection.test(raw)) return [];
  const lines=raw.slice(0,40000).replace(/\r/g,'').split('\n').map(l=>l.trimEnd());
  // An exact-looking page title is not enough if its actual body contains
  // explicit sibling product sections.
  const root=lines.find(l=>/^#\s+/.test(l.trim()));
  const single=singleTitle&&(!root||matched(headingText(root),option,settings))&&!lines.some(l=>{
    const t=l.trim(), h=headingText(t);
    return (/^#{1,6}\s+/.test(t)||/^\*\*[^*]{1,80}\*\*$/.test(t))&&
      foreign(h,option,options)&&!endSection.test(h);
  });
  // Whole-document records are allowed only for an exact, first-party
  // single-model document with model identity in its actual content, not a
  // title-only match. Row-scoped tables remain separate on mixed pages.
  const doc=settings.allowDocumentRecords&&singleTitle&&!rowSections.length&&!foreign(raw,option,options)&&
    (mentioned(raw,option,settings)||matched(raw.slice(0,240),option,settings))?
    documentRecords(raw.slice(0,40000)):[];
  const sections=[...doc,...rowSections.map(r=>({heading:'',anchor:'',...r}))];
  let heading='', anchor='', active=single?'single':'unknown', blocked=false, blockedDepth=0, current=[], targetInSection=false;
  const append=(text,more={})=>{
    if(!text.trim() || noise.test(text.trim()) || injection.test(text)) return;
    sections.push({heading,anchor:anchor===heading?'':anchor,text:text.trim(),...more});
  };
  const flush=()=>{
    if(!current.length) return;
    const text=current.join('\n').trim();current=[];
    if(!text||blocked) return;
    // A mixed source must have a model label, a shared label, or a named
    // statement. A lone root title does not identify unlabeled sibling groups.
    const allowed=['single','target','shared'].includes(active);
    if(allowed&&!foreign(text,option,options)) append(text);
    else if(active!=='other') {
      for(const paragraph of text.split(/\n\s*\n/)) {
        if(!paragraph.trim()||paragraph.includes('|')) continue;
        // In otherwise mixed articles, require the option in the same sentence.
        for(const q of paragraph.split(/(?<=[.!?])\s+|\n+/)){
          if(mentioned(q,option,settings)&&!foreign(q,option,options)&&!comparisons.test(q)&&!noise.test(q)) append(q);
        }
      }
    }
  };
  for(let i=0;i<lines.length;i++){
    const line=lines[i], t=line.trim(), h=headingText(t);
    if(!t){if(current.length)current.push('');continue;}
    if(noise.test(t)||/^\s*[-*]?\s*\[!\[/.test(t)||/^\s*(?:\d+\.\s*)?\[[^\]]+\]\([^)]*\)\s*(?:[|›»>].*)?$/.test(t)) continue;
    if(t.startsWith('|')){
      const method=current.filter(l=>l.trim()).at(-1)?.trim();
      const explicitMethod=settings.review&&method&&/^(?:Method|Test conditions|Test setup):\s+\S/i.test(method)&&
        !foreign(method,option,options)&&!comparisons.test(method)&&method.length<=240;
      flush();const table=[t];
      while(i+1<lines.length&&lines[i+1].trim().startsWith('|'))table.push(lines[++i].trim());
      if(!blocked&&!/advertis|accessor|related products|sponsored/i.test(heading))
        for(const row of namedTable(table,option,settings)){
          // Keep the table's own immediately preceding protocol with the
          // original header and row. Do not inherit an unrelated page method.
          append(row.text,{column:row.column,...(explicitMethod?{anchor:method,testMethod:true}:{})});
        }
      if(blocked)continue;
      // Keep ordinary two-column tables intact only in an identified scope.
      if(['single','target','shared'].includes(active)&&table.every(r=>cells(r).length===2)&&!foreign(table.join('\n'),option,options))append(table.join('\n'));
      continue;
    }
    const md=t.match(/^(#{1,6})\s+/), exact=modelLabel(t,option,options,settings);
    const label=exact && (md||/^\*\*[^*]+\*\*$/.test(t)||exactLabel(h,option,settings)||options.some(o=>cleanName(h)===cleanName(o.name))||/^[\w ]+\d+[a-z]?(?:\s+(?:plus|pro|max|mini|ultra|air))*$/i.test(h));
    const plain=(plainSection.test(h)||titleLine(t,h,lines[i-1],lines[i+1])) && !(/^\*\*/.test(t)&&/^(?:video playback|audio playback|weight)\s*:?$/i.test(h));
    if(md||plain||label||/^\*\*(?:both|all) (?:models|options|plans|products|versions)\*\*$/i.test(t)){
      flush();
      if(endSection.test(h)){blocked=true;blockedDepth=md?md[1].length:1;active='unknown';heading=t;anchor='';continue;}
      if(blockedDepth && (!md || md[1].length>blockedDepth))continue;
      if(blockedDepth && md && md[1].length<=blockedDepth){blockedDepth=0;blocked=false;}
      if(/^\*\*(?:both|all) (?:models|options|plans|products|versions)\*\*$/i.test(t)){
        if(!single && targetInSection && /\b(?:specifications|specs)\b/i.test(title)) {active='shared';anchor=t;} else if(!single){active='unknown';anchor='';}
        continue;
      }
      if(md && mentioned(h,option,settings) && foreign(h,option,options)){
        // A family heading establishes page relevance, not a measurement's owner.
        active='unknown';heading=t;anchor='';blocked=false;targetInSection=false;continue;
      }
      if(label){
        active=exact;anchor=t;if(exact==='target')targetInSection=true;
        if(md) heading=t;
        if(exact==='target')blocked=false;
        else if(md){blocked=true;blockedDepth=md[1].length;}
        continue;
      }
      // New metric headings reset the scope on multi-model pages. Explicit
      // Markdown subheadings under an exact model heading inherit that model.
      const inherited=md && anchor.startsWith('#') && md[1].length>(anchor.match(/^#+/)?.[0].length||0);
      if(md && matched(h,option,settings) && !foreign(h,option,options)) {
        if(md[1].length===1){active=single?'single':'unknown';anchor='';}
        else {active='target';anchor=t;}
        blocked=false;
      }else if(foreign(h,option,options)) {active='other';anchor=t;blocked=true;if(md)blockedDepth=md[1].length;}
      else if(!inherited) {active=single?'single':'unknown';anchor='';}
      if(md&&endSection.test(h))blocked=true;
      else if(md&&(!foreign(h,option,options))&& !endSection.test(h))blocked=false;
      heading=t;targetInSection=active==='target';
      continue;
    }
    if(endSection.test(h)&&h.length<80){flush();blocked=true;active='unknown';continue;}
    if(blocked) continue;
    // Do not let one comparison paragraph invalidate the entire useful article.
    if(foreign(t,option,options)){flush();if(active!=='other'){
      for(const q of t.split(/(?<=[.!?])\s+/))
        if(mentioned(q,option,settings)&&!foreign(q,option,options)&&!comparisons.test(q))append(q);
      if(active==='single'||active==='target')active='unknown';
    } continue;}
    current.push(line);
  }
  flush();
  // A heading is not evidence on its own. Keep the citation context but avoid
  // duplicating identical fragments. Raw content always wins over snippets.
  const seen=new Set();
  return sections.filter(s=>{
    const key=JSON.stringify(s);
    if(seen.has(key)||!s.text||s.text.length<3)return false;
    seen.add(key);return true;
  }).slice(0,160);
}

export function passages(item,name) {
  return scopeSource(item,{id:'o1',name}).map(s=>s.text).join('\n\n');
}

// A storefront's main offer may precede every heading and be followed by a
// catalog of other models. Isolate only the contiguous primary offer card.
// Never borrow title/price/stock from a search snippet or a recommendation.
export function retailListingSection(item,option,options=[option]) {
  const raw=item.raw_content;
  if(typeof raw!=='string'||injection.test(raw)||!matchesOption(item.title||'',option.name)||!contentIdentity(item,option).ok)return null;
  const lines=raw.slice(0,16000).split(/\r?\n/);
  const lead=lines.findIndex((line,i)=>i<40&&(
    (/^#{1,3}\s+/.test(line.trim())&&matchesOption(headingText(line),option.name))||
    (/^!\[/.test(line.trim())&&matchesOption(line.match(/^!\[([^\]]+)\]/)?.[1]||'',option.name)&&
      mentionsOption(new URL(item.url).pathname,option.name))
  ));
  if(lead<0)return null;
  const selected=[];
  for(let i=lead;i<lines.length&&i<lead+45;i++){
    const line=lines[i].trimEnd(),t=line.trim(),h=headingText(t);
    if(i>lead&&(endSection.test(h)||foreign(t,option,options)||/^(?:#{1,6}\s+)?(?:add.on|protection plan|warranty plan|accident .* plan|recommended|accessories|how do you want your item)\b/i.test(h)))break;
    if(i>lead&&/^!\[/.test(t))break;
    if(selected.join('\n').length+line.length+1>900)break;
    selected.push(line);
  }
  const text=selected.join('\n').trim();
  if(!/\b(?:current (?:purchase |sale )?price|purchase price|sale price|buy for|now)\b/i.test(text)||!/(?:USD|US\$|\$)\s*(?:Now\s*)?\$?\d/i.test(text))return null;
  return {heading:'',anchor:'',text,retailListing:true};
}

// Benchmark result pages use stacked labels rather than normal prose. Keep
// the original score block and method fields together for exact citations.
export function benchmarkListingSection(item,option) {
  const raw=item.raw_content;
  if(typeof raw!=='string'||injection.test(raw)||!matchesOption(item.title||'',option.name)||!contentIdentity(item,option).ok)return null;
  const lines=raw.slice(0,16000).split(/\r?\n/);
  const lead=lines.findIndex((line,i)=>i<150&&/^#\s+/.test(line.trim())&&matchesOption(headingText(line),option.name));
  if(lead<0)return null;
  const result=[];
  for(let i=lead;i<lines.length&&i<lead+50;i++){
    const line=lines[i].trimEnd();
    if(i>lead&&(/^(?:#{1,3}\s+)?(?:CPU Information|Memory Information|Single.Core Performance|Multi.Core Performance|Related Results)\b/i.test(line.trim())||otherModel(line,option.name)))break;
    if(result.join('\n').length+line.length+1>900)break;
    result.push(line);
  }
  const text=result.join('\n').trim();
  return /\bGeekbench\s+\d+/.test(text)&&/\b(?:single.core|multi.core)\b/i.test(text)?{heading:'',anchor:'',text,benchmarkListing:true}:null;
}

export function compatibilityListSection(item,option,identityNames=[]){
  const raw=String(item.raw_content||item.content||'').slice(0,40000);
  if(injection.test(raw)||!/\b(?:supported for upgrade|supported devices|compatible devices|supported systems)\b/i.test(item.title||''))return null;
  const lines=raw.split(/\r?\n/);
  const root=lines.find(l=>/^#\s+/.test(l.trim())&&/\b(?:supported for upgrade|supported devices|compatible devices|supported systems)\b/i.test(l));
  if(!root||/\b(?:unsupported|not supported|incompatible)\b/i.test(root))return null;
  // A list item must match the complete model or the exact remainder
  // under its explicit family heading (not a product that shares a prefix).
  let inList=false,family='',familyHeading='';
  for(const line of lines){
    const h=line.trim().match(/^(#{2,6})\s+(.+)/);
    if(h){
      if(/^(?:supported systems|supported devices|compatible devices)$/i.test(h[2].trim())){inList=true;family='';familyHeading='';continue;}
      if(/\b(?:unsupported|not supported|incompatible|excluded)\b/i.test(h[2])){inList=false;family='';continue;}
      if(inList&&h[1].length>=4){family=h[2].trim();familyHeading=line.trim();continue;}
      if(inList){inList=false;family='';}
    }
    if(!inList||!line.trim()||line.trim().startsWith('#'))continue;
    const value=line.trim().replace(/^[-*]\s+/,'');
    if(value.length>100||/\b(?:not supported|unsupported|incompatible|except)\b/i.test(value))continue;
    if(identityNames.some(n=>normalizedModel(value)===normalizedModel(n)||family&&normalizedModel(family+' '+value)===normalizedModel(n)))
      return {heading:root.trim(),anchor:familyHeading,text:line.trim(),compatibilityList:true};
  }
  return null;
}
