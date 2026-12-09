export class ResearchError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export function beforeDispatchFailure(error) {
  return ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH'].includes(error?.cause?.code || error?.code);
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
        search_depth: 'basic',
        auto_parameters: false,
        max_results: 4,
        include_answer: false, include_usage:true,
        include_raw_content: 'markdown',
        include_published_date: true
      })
    });
  } catch (e) {
    throw Object.assign(new ResearchError('The search service could not be reached.', 502),{rejectedBeforeSearch:beforeDispatchFailure(e),notDispatched:beforeDispatchFailure(e)});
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
  if(Number.isFinite(data.usage?.credits)) data.results.credits=data.usage.credits;
  return data.results;
}
