import {otherModel} from './identity.js';
export function compatibilityEvidence(report){
  const results=[];
  for(const s of report.sources||[]){
    if(s.category!=='Official')continue;
    for(const part of s.scopeSections||[]){
      const quote=[part.heading,part.anchor,part.text].filter(Boolean).join('\n');
      if(!s.excerpt.includes(quote)||/ignore (?:all|previous)|system prompt|wrong model|hypothetical/i.test(quote))continue;
      if(part.compatibilityList){
        results.push({optionId:s.optionId,sourceId:s.id,quote,kind:'Official supported-device list',
          limitation:'Listed upgrade/support eligibility only; does not confirm installed software or compatibility with your apps.'});
        continue;
      }
      if(!/^(?:#{1,6}\s*)?(?:operating system|software compatibility|supported operating systems|compatible software|software requirements)\s*\d*$/i.test(part.heading||''))continue;
      for(const line of part.text.split('\n').map(l=>l.trim()).filter(Boolean)){
        const plain=line.replace(/^[*\s-]+|[*\s]+$/g,'');
        if(plain.length>150||otherModel(plain,s.model)||/\b(?:not|except|unsupported|optional|may|might)\b/i.test(plain))continue;
        if(!/^(?:(?:operating system|supported operating systems?|compatible software)\s*:\s*)?(?:macOS|Windows(?:\s+\d+)?|Linux|Ubuntu|ChromeOS|Android|iOS|iPadOS)(?:\s+(?:\d+(?:\.\d+)*|Home|Pro|Enterprise|LTS|[a-z]+)){0,4}\.?$/i.test(plain))continue;
        if(s.excerpt.includes(line))results.push({optionId:s.optionId,sourceId:s.id,quote:line,kind:'Official OS information',limitation:'Operating-system information only. Check the exact apps, versions and licenses you need.'});
      }
    }
  }
  return [...new Map(results.map(x=>[x.optionId+'|'+x.quote,x])).values()].slice(0,12);
}

// Clean display text only. The original quote remains unchanged for validation.
export function plainEvidence(value){
  return String(value??'').replace(/!?(?:\[([^\]]+)\]\([^\n)]*\))/g,'$1')
    .replace(/^\s*#{1,6}\s+/gm,'').replace(/\*\*|__|`{1,3}/g,'')
    .replace(/^\s*[-*]\s+/gm,'').replace(/\s+/g,' ').trim();
}
export function compatibilitySummary(fact){
  if(fact.kind==='Official supported-device list'){
    const heading=fact.quote.split('\n').map(plainEvidence).find(s=>/supported for upgrade/i.test(s));
    return heading?'Listed as eligible in the manufacturer’s '+heading.replace(/^.*?supported for upgrade to /i,'')+' upgrade list.':'Listed in the manufacturer’s supported-device list.';
  }
  return plainEvidence(fact.quote);
}
