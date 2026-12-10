import {matchesOption,mentionsOption,otherModel} from '../public/lib/identity.js';

// Work with the original Markdown. A heading or a named table column is an
// identity boundary, not merely a keyword. Never infer an unlabeled column
// from its position on a flattened comparison page.
const headingText=line=>line.trim().replace(/^#{1,6}\s+/,'').replace(/^\*\*|\*\*$/g,'').replace(/\[\d+\]\(#[^)]+\)/g,'').trim();
const cleanName=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
const noise=/^(?:[-*]\s*)?(?:\d+\.\s*)?\[.*?\]\([^)]*\)\s*$|^!\[|^\s*(?:advertisement|sponsored|share this|sign up|subscribe|cookie settings|skip to content|jump to|\d+ votes?,?\s*\d+ comments?)\b/i;
const endSection=/^(?:related (?:products|articles|posts)|compare (?:all |our )?models|which .{0,80} is right for you|you may also like|more from|similar products|footnotes|advertisements?|sponsored|navigation|shop (?:all|by)|recommended products)\b/i;
const plainSection=/^(?:capacity|storage(?: options)?|size and weight|weight and dimensions|display|power and battery|battery(?: life)?|camera|chip|processor|video playback|audio playback|charging|features|finish|specifications|technical specifications|pricing|plans|floor plans|terms|lease|safety|sensors|operating system|accessibility|privacy)(?:\d+)?$/i;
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
const modelLabel=(line,option,options)=>{
  const text=headingText(line);
  if(cleanName(text)===cleanName(option.name)) return 'target';
  if(options.some(o=>o.id!==option.id && cleanName(text)===cleanName(o.name))) return 'other';
  if (text.length<=80 && !/[.!?;:]/.test(text) && foreign(text,option,options)) return 'other';
  return null;
};
const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());

// Preserve actual text and original heading/anchor. Only explicit, unique
// column labels may select a value in a table shared by multiple options.
function namedTable(lines,option) {
  if(lines.length<3) return [];
  const headers=cells(lines[0]), indexes=headers.map((h,i)=>cleanName(headingText(h))===cleanName(option.name)?i:-1).filter(i=>i>0);
  if(indexes.length!==1||!/^\s*\|?[ :|-]+\|?\s*$/.test(lines[1])) return [];
  return lines.slice(2).filter(r=>cells(r).length===headers.length).map(row=>({text:lines[0]+'\n'+lines[1]+'\n'+row, column:indexes[0]}));
}

export function scopeSource(item,option,options=[option]) {
  const title=item.title||'';
  if(!mentionsOption(title,option.name) && !matchesOption(title,option.name)) return [];
  const singleTitle=matchesOption(title,option.name)&&!foreign(title,option,options);
  if(/\b(?:case|cover|protector|accessories|replacement battery)\s+(?:for|compatible with)\b/i.test(title)) return [];
  const raw=typeof item.raw_content==='string'&&item.raw_content.trim()?item.raw_content:item.content;
  if(typeof raw!=='string'||injection.test(raw)) return [];
  const lines=raw.slice(0,40000).replace(/\r/g,'').split('\n').map(l=>l.trimEnd());
  // An exact-looking page title is not enough if its actual body contains
  // explicit sibling product sections.
  const single=singleTitle&&!lines.some(l=>{
    const t=l.trim(), h=headingText(t);
    return (/^#{1,6}\s+/.test(t)||/^\*\*[^*]{1,80}\*\*$/.test(t))&&
      foreign(h,option,options)&&!endSection.test(h);
  });
  const sections=[];
  let heading='', anchor='', active=single?'single':'unknown', blocked=false, blockedDepth=0, current=[], targetInSection=false;
  const append=(text,more={})=>{
    if(!text.trim() || noise.test(text.trim()) || injection.test(text)) return;
    sections.push({heading,anchor,text:text.trim(),...more});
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
        for(const q of paragraph.split(/(?<=[.!?])\s+/)){
          if(mentionsOption(q,option.name)&&!foreign(q,option,options)&&!comparisons.test(q)&&!noise.test(q)) append(q);
        }
      }
    }
  };
  for(let i=0;i<lines.length;i++){
    const line=lines[i], t=line.trim(), h=headingText(t);
    if(!t){if(current.length)current.push('');continue;}
    if(noise.test(t)||/^\s*[-*]?\s*\[!\[/.test(t)||/^\s*(?:\d+\.\s*)?\[[^\]]+\]\([^)]*\)\s*(?:[|›»>].*)?$/.test(t)) continue;
    if(t.startsWith('|')){
      flush();const table=[t];
      while(i+1<lines.length&&lines[i+1].trim().startsWith('|'))table.push(lines[++i].trim());
      if(!/advertis|accessor|related products|sponsored/i.test(heading))
        for(const row of namedTable(table,option))append(row.text,{column:row.column});
      if(blocked)continue;
      // Keep ordinary two-column tables intact only in an identified scope.
      if(['single','target','shared'].includes(active)&&table.every(r=>cells(r).length===2)&&!foreign(table.join('\n'),option,options))append(table.join('\n'));
      continue;
    }
    const md=t.match(/^(#{1,6})\s+/), exact=modelLabel(t,option,options);
    const label=exact && (md||/^\*\*[^*]+\*\*$/.test(t)||cleanName(h)===cleanName(option.name)||options.some(o=>cleanName(h)===cleanName(o.name))||/^[\w ]+\d+[a-z]?(?:\s+(?:plus|pro|max|mini|ultra))*$/i.test(h));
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
      if(md && mentionsOption(h,option.name) && foreign(h,option,options)){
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
      if(md && matchesOption(h,option.name) && !foreign(h,option,options)) {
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
        if(mentionsOption(q,option.name)&&!foreign(q,option,options)&&!comparisons.test(q))append(q);
      if(active==='single')active='unknown';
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
