const problem = (message, status, details = {}) => Response.json({
  error: message, ...details
}, {
  status
});

// A Basic request already reserved one credit. If the provider reports a
// larger amount, account for the rest in the original UTC buckets even
// though the operation stops. Never let a bad report cause a refund.
export function countExcess(sql,{charged,credits}){
  if(!Array.isArray(charged)||!Number.isFinite(credits)||credits<=1)return;
  const extra=Math.min(Number.MAX_SAFE_INTEGER,Math.ceil(credits))-1;
  for(const key of new Set(charged))if(/^[md][0-9-]+$/.test(key))
    sql('UPDATE usage SET n=n+? WHERE bucket=?',extra,key);
}

export async function freeSearchBudget(config, count, call = fetch, snapshot = {}) {
  let response;
  try {
    response = await call('https://api.tavily.com/usage', {
      headers: {
        Authorization: 'Bearer ' + config.TAVILY_API_KEY
      },
      signal: AbortSignal.timeout(8000),
      redirect: 'error'
    });
    if (response.status === 401 || response.status === 403)
      return problem('Tavily rejected the private testing key. Reconnect Tavily in the launcher.', 503);
    if (!response.ok) throw Error();
    const {
      account,
      key
    } = await response.json();
    const numeric = n => Number.isSafeInteger(n) && n >= 0;
    const noOverage = value => value === 0 || value === null;
    if (typeof account?.current_plan!=='string'||!['researcher', 'free'].includes(account.current_plan.toLowerCase()) ||
      !numeric(account.plan_usage) || !numeric(account.plan_limit) ||
      !noOverage(account.paygo_limit) || !noOverage(account.paygo_usage))
      return problem('Live research paused because the free Tavily allowance could not be confirmed.', 503);
    // An explicit null means no separate key cap. A missing or unreadable
    // key record cannot establish that the key still has sufficient credit.
    if (!key || key.limit !== null && (!numeric(key.limit) || !numeric(key.usage)))
      return problem('The Tavily key allowance could not be confirmed. No search was started.', 503);
    snapshot.tavily = {
      label: 'Tavily account credits', limit: account.plan_limit,
      remaining: Math.max(0, account.plan_limit - account.plan_usage), checkedAt: new Date().toISOString()
    };
    const date = new Date(snapshot.tavily.checkedAt);
    snapshot.tavily.resetAt = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+1, 1)).toISOString();
    delete snapshot.tavilyKey;
    if (key?.limit != null) snapshot.tavilyKey = {
      label: 'Tavily key credits', limit: key.limit, remaining: Math.max(0, key.limit - key.usage),
      resetAt:snapshot.tavily.resetAt, checkedAt: snapshot.tavily.checkedAt
    };
    const short = [snapshot.tavily, snapshot.tavilyKey].find(item => item && item.remaining < count);
    if (short) return problem(short.label + ': ' + short.remaining + ' of ' + short.limit +
      ' left. This request needs ' + count + '. Tavily resets monthly on the first day.', 429, { allowance: snapshot });
    return null;
  } catch {
    return problem('Could not check the free Tavily allowance. No search was started.', 503);
  }
}
