import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  freeSearchBudget,
  privateResearch
} from '../scripts/private-research.js';
import {
  profileFor,
  profiles,
  criteriaFor
} from '../public/lib/domain.js';
import {
  evaluate,
  readValue
} from '../public/lib/evidence.js';
import {
  readStream
} from '../public/lib/local-report.js';

const usage = {
  account: {
    current_plan: 'Researcher',
    plan_usage: 12,
    plan_limit: 1000,
    paygo_usage: 0,
    paygo_limit: 0
  },
  key: {
    usage: 12,
    limit: null
  }
};
const config = {
  DECISIONFLOW_FREE_ONLY: '1',
  TAVILY_API_KEY: 'mock-tavily',
  CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
  CLOUDFLARE_AI_TOKEN: 'mock-cf'
};
const options = [{
  name: 'iPhone 15'
}, {
  name: 'iPhone 16'
}];
test('select criteria by product and use a common profile for mixed hardware', () => {
  const cases = [
    [
      ['iPhone 15', 'iPhone 16 Pro'], 'phone'
    ],
    [
      ['Pixel 9', 'Samsung Galaxy S24 Ultra'], 'phone'
    ],
    [
      ['Galaxy Tab S9', 'iPad Pro'], 'tablet'
    ],
    [
      ['MacBook Air 13-inch M4', 'Galaxy Book 4'], 'laptop'
    ],
    [
      ['AirPods Pro 2', 'Sony WH-1000XM5'], 'headphones'
    ],
    [
      ['Apple Watch SE', 'Galaxy Watch 7'], 'wearable'
    ],
    [
      ['Sony Bravia TV', 'LG monitor'], 'television'
    ],
    [
      ['iPhone 15', 'MacBook Air'], 'electronics'
    ]
  ];
  for (const [names, type] of cases) assert.equal(profileFor(names), type);
  assert.ok(!profiles.phone.includes('thunderbolt') && !profiles.phone.includes('ssd'));
  assert.ok(profiles.laptop.includes('ssd') && !profiles.laptop.includes('thunderbolt'));
  assert.ok(criteriaFor('laptop', ['MacBook Air 13-inch M4', 'MacBook Pro 14-inch M4']).includes('thunderbolt'));
  assert.ok(!criteriaFor('laptop', ['MacBook Air 13-inch M4', 'MacBook Pro 14-inch M4 Max']).includes('thunderbolt'));
});
test('phone measurements keep playback methods and units separate', () => {
  assert.equal(readValue('grams', 'Weight: 171 grams (6.03 ounces)'), 171);
  assert.equal(readValue('playback', 'Video playback: Up to 22 hours'), 22);
  assert.equal(readValue('playback', 'Video playback (streamed): Up to 18 hours'), null);
  assert.equal(readValue('display', '6.1-inch (diagonal) all-screen OLED display'), 6.1);
  assert.equal(readValue('capacity', 'Available in 128, 256 and 512 GB'), null);
  const src = {
    id: 's1',
    optionId: 'o1',
    title: 'iPhone 16 - Technical Specifications',
    category: 'Official',
    excerpt: 'iPhone 16 Pro. Weight: 199 grams.'
  };
  assert.equal(evaluate([{
    id: 'o1',
    name: 'iPhone 16'
  }], 'phone', [src], new Date().toISOString()).grams.o1.value, null);
});
test('free gate blocks paid plans, exhausted balances, paygo, and unavailable usage', async () => {
  assert.equal(await freeSearchBudget(config, 8, async () => Response.json({
    ...usage, account: { ...usage.account, paygo_limit: null }
  })), null);
  for (const [field, value] of [
      ['current_plan', 'Bootstrap'],
      ['plan_usage', 999],
      ['paygo_limit', 12],
      ['paygo_limit', undefined],
      ['paygo_limit', -1],
      ['paygo_usage', 'unknown'],
      ['plan_limit', null]
    ]) {
    assert.ok(await freeSearchBudget(config, 8, async () => Response.json({
      ...usage,
      account: {
        ...usage.account,
        [field]: value
      }
    })));
  }
  assert.ok(await freeSearchBudget(config, 8, async () => new Response('', {
    status: 401
  })));
  assert.ok(await freeSearchBudget(config, 8, async () => {
    throw Error('secret provider error');
  }));
});
test('Apple phone specs retain grams and the main camera with exact source quotes', () => {
  const options = [{id: 'o1', name: 'iPhone 16'}];
  const src = {
    id: 's1', optionId: 'o1', category: 'Official', title: 'iPhone 16 - Tech Specs',
    excerpt: 'Weight: 6.00 ounces (170 grams)\n48MP Fusion Main: 26 mm, ƒ/1.6 aperture, sensor-shift stabilization\n12MP Ultra Wide: 13 mm, ƒ/2.2 aperture'
  };
  const rows = evaluate(options, 'phone', [src], new Date().toISOString());
  assert.equal(rows.grams.o1.value, 170);
  assert.equal(rows.camera.o1.value, 48);
  assert.equal(rows.camera.o1.claims[0].quote, '48MP Fusion Main: 26 mm');
  assert.equal(readValue('camera', '48MP Main: 26 mm'), 48);
  assert.equal(readValue('camera', '12MP Ultra Wide: 13 mm'), null);
  assert.equal(readValue('grams', 'Shipping weight: 6.00 ounces (170 grams)'), null);
});
test('private Worker uses both providers from two names, overrides stale device criteria and persists the budget', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-qa-'));
  t.after(() => rmSync(dir, {
    recursive: true,
    force: true
  }));
  const env = {
    ...config,
    DECISIONFLOW_USAGE_DB: path.join(dir, 'usage.sqlite')
  };
  let searches = 0,
    ai = 0;
  const call = async (url, init) => {
    if (url === 'https://api.tavily.com/usage') {
      assert.equal(init.headers.Authorization, 'Bearer mock-tavily');
      return Response.json(usage);
    }
    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[\da-f]{32}\/ai\/run\/@cf\//);
    assert.equal(init.headers.Authorization, 'Bearer mock-cf');
    assert.equal(init.redirect, 'error');
    ai++;
    return Response.json({
      success: true,
      result: {
        response: '["s1"]'
      }
    });
  };
  const search = async ({
    option
  }) => {
    searches++;
    return [{
      title: option.name + ' - Technical Specifications',
      url: 'https://support.apple.com/' + option.id,
      content: 'Weight: 171 grams; Video playback: Up to 22 hours.'
    }];
  };
  const run = () => privateResearch(JSON.stringify({
    options,
    profile: 'device'
  }), env, {
    call,
    search
  });
  for (let i = 0; i < 2; i++) {
    const report = await readStream(await run(), () => {});
    assert.equal(report.profile, 'phone');
    assert.equal(report.rows.grams.o1.value, 171);
    assert.deepEqual(report.highlights, ['s1']);
    assert.doesNotMatch(JSON.stringify(report), /mock-tavily|mock-cf|Thunderbolt/);
  }
  assert.equal((await run()).status, 429);
  assert.equal(searches, 16);
  assert.equal(ai, 2);
});
test('unconfigured private preview does not call either provider', async () => {
  const response = await privateResearch('{}', {}, {
    call: () => assert.fail(),
    search: () => assert.fail()
  });
  assert.equal(response.status, 503);
});
