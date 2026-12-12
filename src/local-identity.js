import {typeFor} from '../public/lib/domain.js';
import {normalizedModel} from '../public/lib/identity.js';

const descriptor=/\b(?:apartments?|housing|services?)\b/i;
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const compact=s=>normalizedModel(s).replace(/ /g,'');
export function locationTarget(option){
  if(!['housing','service','general','transport'].includes(typeFor(option.name)))return null;
  const name=option.name.trim();
  if(typeFor(name)==='transport')return null; // routes and vehicle models require different evidence, never a street address for the operator
  const explicit=name.match(/^(.+?)\s+(?:at|in)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*(?:apartments?|housing|services?)?$/);
  const implicit=descriptor.test(name)&&name.match(/^(.+?)\s+([A-Z][a-z]+)\s*(?:apartments?|housing|services?)?$/);
  const m=explicit||implicit;
  if(!m)return null;
  const alias=m[1].replace(/\s+(?:apartments?|housing|services?)$/i,'').trim(),city=m[2];
  if(alias.length<4||descriptor.test(city)||/^(?:the|apartment|housing|service)$/i.test(alias))return null;
  return {alias,city};
}
export const addressKey=a=>a.toLowerCase().replace(/\b(?:north|n\.?|south|s\.?|east|e\.?|west|w\.?)\b/g,x=>x[0]).replace(/\b(?:street|st\.?|avenue|ave\.?|road|rd\.?|drive|dr\.?)\b/g,x=>({street:'st',avenue:'ave',road:'rd',drive:'dr'}[x]||x)).replace(/[^a-z0-9]/g,'');
export function localIdentity(item,option,confirmed){
  const target=locationTarget(option);
  if(!target)return null;
  const {alias,city}=target,raw=String(item.raw_content||item.content||'');
  const normalized=normalizedModel(alias);
  const named=s=>(' '+normalizedModel(s)+' ').includes(' '+normalized+' ');
  if(!named(item.title||''))return null;
  const host=new URL(item.url).hostname.replace(/^www\./,'').split('.')[0];
  const official=[compact(alias),compact(alias.replace(/^the /i,'')),compact(alias+city),compact(alias.replace(/^the /i,'')+city)].includes(host);
  const clean=s=>s.replace(/\]\([^)]*\)/g,' ').replace(/\[/g,'').replace(/\s+/g,' ');
  const pattern=new RegExp('\\b(\\d{1,6}\\s+(?:[A-Za-z.\'’-]+\\s+){1,9}(?:st(?:reet)?|ave(?:nue)?|rd|road|dr(?:ive)?|blvd|lane|ln|way|court|ct)\\.?)\\s*,?\\s*'+escape(city)+'\\s*,?\\s+[A-Z]{2}\\b','i');
  // Prefer the title's own address over a footer or nearby listing.
  const found=clean(item.title||'').match(pattern)||clean(raw).match(pattern);
  // An address-less pricing subpage can inherit identity only from an
  // already checked first-party page on exactly the same host.
  if(!found){
    if(!confirmed||!official||new URL(confirmed.url).hostname!==new URL(item.url).hostname||item.raw_content)return null;
    return {...target,address:confirmed.localIdentity.address,official,contextOnly:true};
  }
  const heading=raw.split(/\n/).find(l=>/^#\s/.test(l));
  if(heading&&!named(heading)&&!named(raw.slice(0,500)))return null;
  return {...target,address:found[1],official};
}

// Transport options often describe an action rather than the name used by
// a source. Preserve a matching operator or vehicle as context; route,
// condition, trim and fare still need independent claim-level proof.
export function transportIdentity(item,option){
  if(typeFor(option.name)!=='transport')return null;
  const name=option.name.trim();
  const vehicle=name.match(/^(?:buy|buying|own|owning)\s+(?:a\s+)?(?:used\s+|new\s+)?(20\d{2}\s+[^]+?)(?:\s+car|\s+vehicle)?$/i);
  const ride=name.match(/^(?:use|using|take|taking)\s+(.+?)\s+(?:rides?|rideshare|taxi)\s+in\s+(.+)$/i);
  const alias=vehicle?.[1]||ride?.[1];
  if(!alias)return null;
  const raw=String(item.raw_content||item.content||'');
  const title=' '+normalizedModel(item.title||'')+' ',body=' '+normalizedModel(raw)+' ';
  const target=' '+normalizedModel(alias)+' ';
  if(!title.includes(target)||!body.includes(target))return null;
  if(ride&&!title.includes(' '+normalizedModel(ride[2])+' ')&&!body.includes(' '+normalizedModel(ride[2])+' '))return null;
  return {alias,contextOnly:true};
}
