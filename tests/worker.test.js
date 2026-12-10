import {aiFixture} from './ai-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DatabaseSync
} from 'node:sqlite';
import {
  ResearchUsage,
  limits
} from '../src/usage.js';
import {
  createWorker
} from '../src/worker.js';
import {
  ResearchError,
  tavily
} from '../src/providers.js';
import {
  readStream
} from '../public/lib/local-report.js';
const sampleOptions = [{
  name: 'Elm Apartment',
  url: 'https://homes.com/elm'
}, {
  name: 'Oak Apartment',
  url: 'https://homes.com/oak'
}];

function bindings(extra = {}) {
  const db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(query, ...params) {
        const stmt = db.prepare(query);
        return {
          toArray: () => stmt.all(...params),
          ...(!query.startsWith('SELECT') && {
            result: stmt.run(...params)
          })
        };
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const v = fn();
        db.exec('COMMIT');
        return v;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const env = {
    DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify({used:0,freePlan:true,exclusive:true,checkedAt:new Date().toISOString()}),
    DECISIONFLOW_ACCESS_CODE: 'fixture-only',
    AI:{run:async(_,input)=>aiFixture(input)},
    TAVILY_API_KEY: 'fixture-only',
    ...extra
  };
  const ledger = new ResearchUsage({
    storage
  }, env);
  env.RESEARCH_USAGE = {
    idFromName: s => s,
    get: () => ({
      fetch: (u, opt) => ledger.fetch(new Request(u, opt))
    })
  };
  return env;
}
const request = (body = {
  action:"research", requestId:crypto.randomUUID(), options: sampleOptions
}, headers = {}, method = 'POST') => new Request('https://app.example/api/research', {
  method,
  headers: {
    Authorization: 'Bearer fixture-only',
    'Content-Type': 'application/json',
    ...headers
  },
  ...(method === 'POST' ? {
    body: JSON.stringify(body)
  } : {})
});
test('unauthorized, wrong origin, wrong method and missing shared guard cannot search', async () => {
  const w = createWorker(() => assert.fail()),
    env = bindings();
  assert.equal((await w.fetch(request({}, {
    Authorization: 'invalid'
  }), env)).status, 401);
  assert.equal((await w.fetch(request({}, {
    Origin: 'https://other.com'
  }), env)).status, 403);
  assert.equal((await w.fetch(request({}, {}, 'GET'), env)).status, 405);
  assert.equal((await w.fetch(request(), {
    ...env,
    RESEARCH_USAGE: null
  })).status, 503);
  assert.equal((await w.fetch(request({
    options: [{
      name: 'abc',
      url: 'https://127.0.0.1'
    }, {
      name: 'def'
    }]
  }), env)).status, 400);
  assert.equal((await w.fetch(request({
    junk: 'x'.repeat(4100)
  }), env)).status, 413);
});
test('health and retired prototype endpoint', async () => {
  const w = createWorker();
  assert.deepEqual(await (await w.fetch(new Request('https://app.example/api/health'), {})).json(), {
    status: 'ok',
    backend: true
  });
  assert.equal((await w.fetch(new Request('https://app.example/api/research-test'), {})).status, 410);
});
test('normal entry point streams actual progress and a cited report', async () => {
  let calls = 0;
  const w = createWorker(async ({
    option
  }) => {
    calls++;
    return [{
      title: option.name,
      url: option.url,
      content: 'Floor area: 550 sq ft.'
    }];
  });
  const stages = [],
    r = await readStream(await w.fetch(request(), bindings()), ev => stages.push(ev));
  assert.equal(calls, 4);
  assert.equal(r.rows.area.o2.value, 550);
  assert.equal(r.sources.length, 2);
  assert.deepEqual(stages.filter(s => s.stage.startsWith('Collected')).map(s => s.done), [1, 2, 3, 4]);
});
test('persistent reservations enforce the cap across Worker instances, including concurrent requests', async () => {
  let calls = 0;
  const env = bindings({
    MONTHLY_SEARCH_CAP: '8'
  });
  const res = await Promise.all([1, 2, 3].map(() => createWorker(async () => {
    calls++;
    return [];
  }).fetch(request(), env)));
  assert.deepEqual(res.map(x => x.status).sort(), [200, 409, 409]);
  await Promise.all(res.map(r => r.text()));
  assert.equal(calls, 4);
  assert.equal(limits({
    MONTHLY_SEARCH_CAP: 900000
  }).month, 800);
});
test('AI has a separate ceiling; reading report and priority changes spend nothing', async () => {
  let ai = 0;
  const env = bindings({
    DAILY_AI_CAP: '4',
    AI: {
      run: async (_,input) => {
        ai++;
        return aiFixture(input);
      }
    }
  });
  const w = createWorker(async ({
    option
  }) => [{
    title: option.name,
    url: option.url,
    content: 'Floor area: 550 sq ft.'
  }]);
  const a = await readStream(await w.fetch(request(), env), () => {}),
    b = await readStream(await w.fetch(request(), env), () => {});
  assert.equal(ai, 3);
  assert.ok(a.highlights.includes('s1'));
  assert.deepEqual(b.highlights, a.highlights);
});
test('provider error is readable, spent reservations are retained, secrets stay server-side', async () => {
  const env = bindings({
    MONTHLY_SEARCH_CAP: 4
  });
  const w = createWorker(async () => {
    throw new ResearchError('The search allowance is unavailable.', 429);
  });
  const res = await w.fetch(request(), env);
  await assert.rejects(readStream(res, () => {}), /allowance/);
  assert.equal((await w.fetch(request(), env)).status, 429);
});
test('upstream failure after evidence yields a partial report and stops the loop', async () => {
  let n = 0;
  const w = createWorker(async ({
    option
  }) => {
    if (n++) throw Error('private provider payload');
    return [{
      title: option.name,
      url: option.url,
      content: 'Floor area: 400 sq ft.'
    }];
  });
  const r = await readStream(await w.fetch(request(), bindings()), () => {});
  assert.equal(n, 2);
  assert.match(r.warnings.join(' '), /partial/);
  assert.ok(!JSON.stringify(r).includes('private provider'));
});
test('Tavily adapter uses only bounded basic searches at a fixed HTTPS endpoint', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.tavily.com/search');
    const data = JSON.parse(opts.body);
    assert.equal(data.search_depth, 'basic');
    assert.equal(data.auto_parameters, false);
    assert.equal(data.include_raw_content, 'markdown');
    assert.equal(data.max_results, 4);
    return Response.json({
      results: []
    });
  });
  assert.deepEqual(await tavily({
    query: 'Elm',
    domains: []
  }, {
    TAVILY_API_KEY: 'mock'
  }), []);
  mock.mock.mockImplementation(async () => new Response('', {
    status: 432
  }));
  await assert.rejects(tavily({
    query: 'Elm',
    domains: []
  }, {}), /allowance/);
});

test('known DNS failures cost zero search allowance while an uncertain timeout stays charged', async t=>{
  let env=bindings();
  const w=createWorker(tavily);
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Object.assign(Error(),{cause:{code:'ENOTFOUND'}})});
  const attempt=async()=>readStream(await w.fetch(request(),env),()=>{});
  await assert.rejects(attempt(),/could not be reached/);
  const balance=async n=>(await env.RESEARCH_USAGE.get('shared-v1').fetch('https://usage/reserve',{method:'POST',body:JSON.stringify({phase:'start',count:n})})).status;
  // Lower the ceiling so the next reservation distinguishes one charge from zero.
  env.MONTHLY_SEARCH_CAP=8;
  assert.equal(await balance(8),200);
  env=bindings({MONTHLY_SEARCH_CAP:8});
  mock.mock.mockImplementation(async()=>{throw new DOMException('timeout','TimeoutError')});
  await assert.rejects(attempt(),/could not be reached/);
  assert.equal(await balance(8),429);
});
