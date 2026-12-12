// Only apply the US storefront policy to decisions with a declared US market.
import {purchaseProfiles} from './research-plan.js';
export function marketPage(url,profile,category){
  if(!purchaseProfiles.has(profile)||!['Official','Marketplace','Provided website'].includes(category)||!url)return {};
  let u;
  try{u=new URL(url);}catch{return {reason:'Invalid source URL'};}
  const path=u.pathname.toLowerCase();
  const locale=path.match(/^\/(?:[a-z]{2}[-_]([a-z]{2,4})|(au|ca|gb|uk|in|jp|de|fr|nz|us))(?=\/|$)/);
  const country=(locale?.[1]||locale?.[2]||'');
  if(country&&country!=='us'||/\.(au|ca|uk|nz|de|fr|jp|in)$/.test(u.hostname)||
    ['country','market','region'].some(k=>/^[a-z]{2}$/i.test(u.searchParams.get(k)||'')&&!/^us$/i.test(u.searchParams.get(k))))
    return {reason:'Outside the selected US market'};
  if(category==='Marketplace'&&(/\/(search(page\.jsp)?|s|p\/pl|c\/kp|c\/best-sellers|browse|category|b)(\/|$)/.test(path)||u.searchParams.has('q')))
    return {reason:'Retail directory without a specific offer'};
  u.searchParams.delete('locale');
  if(category==='Official'&&locale&&path.length>locale[0].length+1)
    return {key:u.hostname+u.pathname.slice(locale[0].length)+u.search,rank:path.startsWith('/en-us/')?3:2};
  return {};
}
export function marketSources(sources,profile){
  const seen=new Set();
  return sources.filter(s=>{
    const {reason,key}=marketPage(s.url,profile,s.category);
    if(reason)return false;
    if(!key)return true;
    const id=s.optionId+'|'+key;
    if(seen.has(id))return false;
    seen.add(id);
    return true;
  });
}
