import { publicURL } from '../public/lib/domain.js';
export class ResearchError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export function beforeDispatchFailure(error) {
  return ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH'].includes(error?.cause?.code || error?.code);
}
export function uncertainSearchTimeout(error) {
  const code=error?.cause?.code||error?.code;
  return !beforeDispatchFailure(error)&&(error?.name==='TimeoutError'||['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code));
}
export async function tavily(job, env) {
  let response;
  try {
    response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: 'Bearer ' + env.TAVILY_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        query: job.query,
        include_domains: job.domains,
        ...(job.country==='united states'?{country:'united states'}:{}),
        ...(job.exactModel?{exact_match:true}:{}),
        search_depth: 'basic',
        auto_parameters: false,
        max_results: 4,
        include_answer: false, include_usage:true,
        include_raw_content: 'markdown',
        include_published_date: true
      })
    });
  } catch (e) {
    throw Object.assign(new ResearchError('The search service could not be reached.', 502),{rejectedBeforeSearch:beforeDispatchFailure(e),notDispatched:beforeDispatchFailure(e),searchTimeout:uncertainSearchTimeout(e)});
  }
  if (!response.ok) {
    const limited = [402, 429, 432, 433].includes(response.status);
    const error = new ResearchError(limited ? 'Tavily rejected the search under its provider allowance or request rate limit.' :
      'Tavily could not complete the search (HTTP ' + response.status + ').', limited ? 429 : 502);
    error.rejectedBeforeSearch = [400, 401, 402, 403, 404, 422, 429, 432, 433].includes(response.status);
    throw error;
  }
  const data = await response.json();
  if (!Array.isArray(data.results)) throw new ResearchError('Search returned an unreadable response.', 502);
  if(Number.isFinite(data.usage?.credits)){
    if(data.usage.credits>1||data.usage.credits<0||!Number.isInteger(data.usage.credits))
      throw Object.assign(new ResearchError('Basic Search returned unexpected credit usage. Further Tavily requests stopped.',502),{providerCredits:data.usage.credits,stopTavily:true});
    data.results.credits=data.usage.credits;
  }
  return data.results;
}

// Extract only already-discovered, public HTTPS pages. Never fetch arbitrary
// user links from the Worker itself, and never send private query strings.
export function extractURL(value) {
  const url=publicURL(value);
  if(!url)return '';
  const parsed=new URL(url);
  try {
    if(parsed.search||/\b(?:login|log-in|signin|sign-in|account|checkout|cart|orders?|payment|token|session)\b/i.test(decodeURIComponent(parsed.pathname)))return '';
    return url;
  }catch{return '';}
}
export const maxExtractURLs=4;
export async function tavilyExtract(urls,env,call=fetch) {
  if(!Array.isArray(urls)||!urls.length||urls.length>maxExtractURLs||new Set(urls).size!==urls.length||
    urls.some(u=>!extractURL(u)||extractURL(u)!==u))
    throw Object.assign(new ResearchError('Invalid extraction targets.',400),{notDispatched:true,rejectedBeforeSearch:true});
  let response;
  try{
    response=await call('https://api.tavily.com/extract',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+env.TAVILY_API_KEY,'Content-Type':'application/json'},
      // Request complete Markdown, not reranked fragments that can lose the
      // model or column headings. Basic depth only; no images or advanced fallback.
      body:JSON.stringify({urls,extract_depth:'basic',format:'markdown',timeout:10,
        include_images:false,include_favicon:false,include_published_date:true,include_usage:true})
    });
  }catch(e){
    throw Object.assign(new ResearchError('The extraction service could not be reached.',502),{
      rejectedBeforeSearch:beforeDispatchFailure(e),notDispatched:beforeDispatchFailure(e)});
  }
  if(!response.ok){
    throw Object.assign(new ResearchError('Tavily could not complete extraction (HTTP '+response.status+').',response.status===429?429:502),{
      rejectedBeforeSearch:[400,401,402,403,404,422,429,432,433].includes(response.status)});
  }
  const data=await response.json();
  if(!Array.isArray(data.results)||!Array.isArray(data.failed_results))throw new ResearchError('Extract returned an unreadable response.',502);
  const credits=data.usage?.credits;
  if(Number.isFinite(credits)&&(credits<0||credits>1||!Number.isInteger(credits)))
    throw Object.assign(new ResearchError('Extract returned unexpected credit usage. Further Tavily requests stopped.',502),{providerCredits:credits,stopTavily:true});
  const seen=new Set(),results=[];
  for(const item of data.results){
    const url=extractURL(item?.url);
    if(!urls.includes(url)||seen.has(url)||typeof item.raw_content!=='string'||!item.raw_content.trim())continue;
    seen.add(url);
    results.push({url,raw_content:item.raw_content.slice(0,40000),
      ...(typeof item.published_date==='string'?{published_date:item.published_date.slice(0,80)}:{})});
  }
  const failed=[...new Set(data.failed_results.map(item=>extractURL(item?.url)).filter(url=>urls.includes(url)&&!seen.has(url)))];
  return {results,failed,credits:Number.isInteger(credits)?credits:null,
    // A confirmed all-failed batch costs nothing. A response that omits URLs
    // is uncertain; do not refund its safety reservation.
    confirmedNoCharge:results.length===0&&failed.length===urls.length&&(credits===0||credits==null)};
}
