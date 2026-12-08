import {
  test
} from 'node:test';
import assert from 'node:assert/strict';
import {
  fileKind,
  extract
} from '../public/lib/files.js';
import {
  sample
} from '../public/lib/demo.js';
import {
  saved,
  save,
  remove
} from '../public/lib/storage.js';
import {
  defaultSettings,
  score,
  costEstimate
} from '../public/lib/scoring.js';
import {
  localReport
} from '../public/lib/local-report.js';
import {
  validateOptions
} from '../public/lib/domain.js';
test('file signatures, size limit, MIME mismatch, unsupported or empty files', async () => {
  const f = (bytes, type) => new File([new Uint8Array(bytes)], 'file', {
    type
  });
  assert.equal(await fileKind(f([37, 80, 68, 70, 45], 'application/pdf')), 'application/pdf');
  assert.equal(await fileKind(f([137, 80, 78, 71, 13, 10, 26, 10], 'image/png')), 'image/png');
  for (const bad of [f([], 'image/jpeg'), f([60, 104, 116, 109, 108], 'image/png'), f([37, 80, 68, 70, 45],
      'image/jpeg'), new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big')]) await assert.rejects(fileKind(bad));
});
test('saved report round trip, rename, priority updates, deletion, malformed entry and storage failure', () => {
  const data = new Map(),
    store = {
      get length() {
        return data.size;
      },
      key: i => [...data.keys()][i],
      setItem: (k, v) => data.set(k, v),
      getItem: k => data.get(k),
      removeItem: k => data.delete(k)
    };
  const r = sample(),
    s = defaultSettings(r);
  save(r, s, store);
  let [v] = saved(store);
  assert.deepEqual(v.report, r);
  r.title = 'Housing';
  s.weights.area = 5;
  save(r, s, store);
  data.set('df-report-v1:broken', '{}!');
  [v] = saved(store);
  assert.equal(v.report.title, 'Housing');
  assert.equal(v.settings.weights.area, 5);
  remove(r.id, store);
  assert.equal(saved(store).length, 0);
  assert.throws(() => save(r, s, {
    setItem() {
      throw Error();
    }
  }), /storage/);
});
test('local transport report uses reviewed facts, exact period, negative adjustments and unknown values', () => {
  const opts = validateOptions([{
    name: 'City bus'
  }, {
    name: 'Ride service'
  }]);
  const now = new Date().toISOString().slice(0, 10);
  const r = localReport(opts, 'transport', {
    options: ['Monthly cost: USD 80; Upfront cost: USD 10.', 'Monthly cost: USD 140.'].map(notes => ({
      notes,
      published: now
    })),
    requirements: '',
    context: 'Getting to work'
  });
  const s = defaultSettings(r);
  assert.equal(r.rows.monthly.o1.value, 80);
  assert.equal(r.rows.upfront.o2.value, null);
  assert.equal(costEstimate(r, s, 'o1').total, 970);
  s.adjustments.o1 = -1000;
  assert.equal(costEstimate(r, s, 'o1').total, 10);
});
test('unscored unknowns, all zero, ties, and personal budget do not manufacture a winner', () => {
  const r = sample(),
    s = defaultSettings(r);
  Object.keys(s.weights).forEach(k => s.weights[k] = 0);
  assert.equal(score(r, s).ranked[0].score, null);
  s.weights.rent = 5;
  s.adjustments.o1 = 200;
  assert.equal(score(r, s).title, 'A close call');
  s.budget = 500;
  assert.match(score(r, s).title, /No option/);
});

test('source-linked personal ratings require a source belonging to each option', () => {
  const r = sample(),
    s = defaultSettings(r);
  Object.keys(s.weights).forEach(k => s.weights[k] = 0);
  s.weights.personal = 5;
  s.ratings = {
    o1: {
      value: 5,
      sourceId: 's1'
    },
    o2: {
      value: 2,
      sourceId: 's1'
    }
  };
  assert.equal(score(r, s).ranked[0].score, null);
  s.ratings.o2.sourceId = 's2';
  assert.equal(score(r, s).title, r.options[0].name);
});
test('scenario duration can reverse fit when user confirms all cost assumptions', () => {
  const opts = validateOptions([{
      name: 'Annual membership'
    }, {
      name: 'Flex membership'
    }]),
    published = new Date().toISOString().slice(0, 10);
  const r = localReport(opts, 'service', {
      options: ['Monthly cost: USD 10; Upfront cost: USD 200.', 'Monthly cost: USD 30; Upfront cost: USD 0.'].map(
        notes => ({
          notes,
          published
        }))
    }),
    s = defaultSettings(r);
  s.weights = {
    total: 3
  };
  s.compareTotals = true;
  s.months = 2;
  assert.equal(score(r, s).title, opts[1].name);
  s.months = 24;
  assert.equal(score(r, s).title, opts[0].name);
});
test('cached evidence must be live, recent and match the options and profile', async () => {
  const {
    recentEvidence
  } = await import('../public/lib/storage.js');
  const r = sample();
  r.mode = 'live';
  r.sources[0].url = 'https://homes.com/alder';
  const data = JSON.stringify({
      report: r,
      settings: defaultSettings(r)
    }),
    store = {
      length: 1,
      key: () => 'df-report-v1:cached',
      getItem: () => data
    };
  const day = 86400000;
  assert.equal(recentEvidence(r.options, r.profile, store, Date.parse(r.date) + day).id, r.id);
  assert.equal(recentEvidence(r.options, r.profile, store, Date.parse(r.date) + 8 * day), undefined);
  assert.equal(recentEvidence([...r.options].reverse(), r.profile, store, Date.parse(r.date)), undefined);
});

test('oversized image dimensions are rejected before OCR starts', async () => {
  const header = new Uint8Array(24);
  header.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const data = new DataView(header.buffer);
  data.setUint32(16, 10000);
  data.setUint32(20, 10000);
  await assert.rejects(extract(new File([header], 'oversize.png', {
    type: 'image/png'
  })), /12 megapixels/);
});
