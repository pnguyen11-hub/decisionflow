// Local adapter for the same Worker used on Cloudflare. No listening socket or public route.
import {
  writeFileSync,
  renameSync
} from 'node:fs';
import path from 'node:path';
import {
  DatabaseSync
} from 'node:sqlite';
import {
  randomUUID
} from 'node:crypto';
import {
  pathToFileURL
} from 'node:url';
import {
  createWorker
} from '../src/worker.js';
import {
  ResearchUsage
} from '../src/usage.js';
import {
  tavily,
  ResearchError
} from '../src/providers.js';

const modelName = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const problem = (message, status) => Response.json({
  error: message
}, {
  status
});

export async function freeSearchBudget(config, count, call = fetch) {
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
    if (!['researcher', 'free'].includes(String(account?.current_plan).toLowerCase()) ||
      !numeric(account.plan_usage) || !numeric(account.plan_limit) ||
      !noOverage(account.paygo_limit) || !noOverage(account.paygo_usage))
      return problem('Live research paused because the free Tavily allowance could not be confirmed.', 503);
    if (account.plan_limit - account.plan_usage < count ||
      (numeric(key?.limit) && numeric(key?.usage) && key.limit - key.usage < count))
      return problem('This search would exceed the remaining free Tavily credits.', 429);
    return null;
  } catch {
    return problem('Could not check the free Tavily allowance. No search was started.', 503);
  }
}

function sqliteStorage(db) {
  return {
    sql: {
      exec(query, ...args) {
        const statement = db.prepare(query);
        if (query.startsWith('SELECT')) return {
          toArray: () => statement.all(...args)
        };
        statement.run(...args);
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export async function privateResearch(body, config, {
  call = fetch,
  search = tavily,
  stats = {
    searches: 0,
    aiResponded: false
  }
} = {}) {
  if (config.DECISIONFLOW_FREE_ONLY !== '1' || !config.TAVILY_API_KEY ||
    !/^[a-f0-9]{32}$/i.test(config.CLOUDFLARE_ACCOUNT_ID || '') || !config.CLOUDFLARE_AI_TOKEN)
    return problem('Connect Tavily and Workers AI in Preview.command to start private web research.', 503);
  const localCode = randomUUID(),
    db = new DatabaseSync(config.DECISIONFLOW_USAGE_DB);
  db.exec('PRAGMA busy_timeout=4000');
  const ledger = new ResearchUsage({
    storage: sqliteStorage(db)
  }, {
    MONTHLY_SEARCH_CAP: 120,
    DAILY_SEARCH_CAP: 16,
    TEN_MINUTE_RUN_CAP: 2,
    DAILY_AI_CAP: 2
  });
  let planError;
  const env = {
    TAVILY_API_KEY: config.TAVILY_API_KEY,
    DECISIONFLOW_ACCESS_CODE: localCode,
    RESEARCH_USAGE: {
      idFromName: name => name,
      get: () => ({
        async fetch(url, init) {
          const {
            count
          } = JSON.parse(init.body);
          const failed = await freeSearchBudget(config, count, call);
          if (failed) {
            planError = failed;
            return failed;
          }
          return ledger.fetch(new Request(url, init));
        }
      })
    },
    AI: {
      async run(model, input) {
        if (model !== modelName) throw Error('Unsupported model');
        const reply = await call('https://api.cloudflare.com/client/v4/accounts/' + config.CLOUDFLARE_ACCOUNT_ID + '/ai/run/' + model, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(18000),
          headers: {
            Authorization: 'Bearer ' + config.CLOUDFLARE_AI_TOKEN,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(input)
        });
        if (reply.status === 401 || reply.status === 403) throw new ResearchError('Workers AI rejected the local connection. Check the account ID and inference token in Preview.command --setup.', 503);
        if (reply.status === 429) throw new ResearchError('Workers AI reached its limit. The sourced comparison is available.', 429);
        if (!reply.ok) throw Error('AI unavailable');
        const data = await reply.json();
        if (data.success !== true) throw Error('AI unavailable');
        stats.aiResponded = true;
        return data.result;
      }
    }
  };
  // The ledger is used before research begins. The stream never references the database.
  try {
    const response = await createWorker(async (job, env) => {
      const results = await search(job, env);
      stats.searches++;
      return results;
    }).fetch(new Request('http://127.0.0.1/api/research', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + localCode,
        'Content-Type': 'application/json'
      },
      body
    }), env);
    return planError || response;
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let body = '';
    for await (const chunk of process.stdin) {
      body += chunk;
      if (Buffer.byteLength(body) > 4096) throw Error();
    }
    const stats = {
      searches: 0,
      aiResponded: false
    };
    const response = await privateResearch(body, process.env, {
      stats
    });
    process.stdout.write(JSON.stringify({
      status: response.status,
      type: response.headers.get('content-type')
    }) + '\n');
    for await (const chunk of response.body) process.stdout.write(chunk);
    // Local connection receipt contains no queries, document text or account identifiers.
    if (process.env.DECISIONFLOW_USAGE_DB) {
      const file = path.join(path.dirname(process.env.DECISIONFLOW_USAGE_DB), 'last-run.json');
      const temp = file + '.' + randomUUID();
      writeFileSync(temp, JSON.stringify({
        finished: new Date().toISOString(),
        httpStatus: response.status,
        ...stats
      }), {
        mode: 0o600
      });
      renameSync(temp, file);
    }
  } catch {
    process.exitCode = 1;
  }
}
