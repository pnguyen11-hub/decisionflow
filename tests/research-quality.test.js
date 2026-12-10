import test from 'node:test';
import assert from 'node:assert/strict';
import { research } from '../src/research.js';
import { matchesOption, collect } from '../src/sources.js';
import { validateOptions } from '../public/lib/domain.js';
import { attachDetails } from '../public/lib/local-report.js';
import { evaluate } from '../public/lib/evidence.js';
import { validateAnalysis } from '../src/analysis.js';
import { costEstimate, defaultSettings, score, valueFor } from '../public/lib/scoring.js';
import { practicalValue } from '../public/lib/preferences.js';

const date = '2026-12-08T20:00:00Z';
const options = validateOptions(['iPhone 15', 'iPhone 16'].map((name) => ({ name })));
// Reconstructed from public specifications, not a copy of the lost run.
// https://support.apple.com/en-us/111831 and https://support.apple.com/en-us/121029
function specs(index) {
  const model = options[index].name;
  return {
    title: model + ' - Tech Specs',
    url: 'https://support.apple.com/en-us/' + ['111831', '121029'][index],
    content: 'Technical specifications for ' + model,
    published_date: '2010-05-18',
    raw_content: [
      model,
      '## Capacity',
      '* 128GB',
      '* 256GB',
      '* 512GB',
      '## Size and Weight',
      '| Weight | ' + ['6.03 ounces (171 grams)', '6.00 ounces (170 grams)'][index] + ' |',
      '6.1-inch (diagonal) all-screen OLED display',
      '48MP ' + (index ? 'Fusion ' : '') + 'Main: 26 mm, ƒ/1.6 aperture',
      'Video playback: Up to ' + [20, 22][index] + ' hours',
      'Video playback (streamed): Up to ' + [16, 18][index] + ' hours'
    ].join('\n')
  };
}
const replay = () =>
  research({ options, now: date, search: async ({ option }) => [specs(options.indexOf(option))] });
test('rebuilds twelve cited cells, base and storage choices; withholds prices and 2010 date', async () => {
  const r = await replay();
  const expected = {
    grams: [171, 170],
    capacity: [128, 128],
    display: [6.1, 6.1],
    camera: [48, 48],
    playback: [20, 22],
    streamed: [16, 18],
    price: [null, null]
  };
  for (const [key, values] of Object.entries(expected))
    for (const [i, o] of options.entries()) {
      const cell = r.rows[key][o.id];
      assert.equal(cell.value, values[i], key + ' ' + o.name);
      if (cell.value !== null)
        assert.ok(
          cell.claims.some((c) =>
            r.sources.find((s) => s.id === c.sourceId && s.optionId === o.id)?.excerpt.includes(c.quote)
          )
        );
    }
  assert.deepEqual(r.rows.capacity.o2.configurations, [128, 256, 512]);
  assert.ok(r.sources.every((s) => s.published === null));
});
test('rejects sibling models in title, URL and source text across families', () => {
  for (const [name, sibling] of [
    ['iPhone 16', 'iPhone 16e'],
    ['Pixel 9', 'Pixel 9 Pro XL'],
    ['Atlas 4', 'Atlas 5']
  ]) {
    assert.equal(matchesOption(sibling + ' review', name), false);
    const src = [];
    for (const [slug, content] of [
      [sibling, 'Weight: 170 grams'],
      [name, sibling + ' weighs 180 grams.']
    ])
      collect(
        [{ title: name + ' review', url: 'https://example.com/' + slug.replaceAll(' ', '-'), content }],
        { id: 'o1', name },
        date,
        src
      );
    assert.equal(src.length, 0, name);
  }
});
test('AI locates grounded facts and short firsthand observations; invented values and questions fail', async () => {
  const sources = [
    {
      id: 's1',
      category: 'Official',
      optionId: 'o1',
      title: 'Atlas 4 specs',
      excerpt: 'In the hand this handset comes in at 170 g.'
    },
    {
      id: 's2',
      category: 'Community',
      optionId: 'o1',
      title: 'Atlas 4',
      excerpt: 'Should I buy one?\nI found the small buttons difficult to use.'
    },
    {
      id: 's3',
      category: 'Independent review',
      optionId: 'o1',
      title: 'Atlas 4 review',
      excerpt: 'We measured 9 hours of runtime at 200 nits.'
    }
  ];
  const fact = { key: 'grams', value: 170, quote: sources[0].excerpt, optionId: 'o1', sourceId: 's1' };
  const data = validateAnalysis(
    {
      facts: [fact, { ...fact, value: 900 }, { ...fact, sourceId: 's9' }, { ...fact, optionId: 'o2' }],
      findings: [
        { sourceId: 's2', quote: 'Should I buy one?' },
        { sourceId: 's3', quote: 'All owners agree.' }
      ]
    },
    sources,
    ['grams']
  );
  assert.equal(data.facts.length, 1);
  assert.deepEqual(
    data.findings.map((f) => f.kind),
    ['Owner experience', 'Independent test']
  );
  const r = attachDetails({ options, profile: 'phone', sources, date, facts: data.facts }, { options: [] });
  assert.equal(r.rows.grams.o1.value, 170);
  const disguised = { ...sources[0], excerpt: 'In the hand this handset does not weigh 170 g.' };
  assert.equal(
    validateAnalysis({ facts: [{ ...fact, quote: disguised.excerpt }] }, [disguised], ['grams']).facts.length,
    0
  );
});
test('everyday value priorities, two assumed prices and hard requirements stay distinct', async () => {
  const r = { ...(await replay()), context: 'Everyday personal use. Price-to-performance matters.' };
  const s = defaultSettings(r);
  assert.equal(s.weights.price, 5);
  assert.equal(s.weights.playback, 5);
  assert.ok(score(r, s).ranked.every((o) => o.score === null));
  s.assumedPrices = { o1: 500, o2: 590 };
  assert.match(practicalValue(r, s, 'price', valueFor).text, /Confirm/);
  s.comparable.price = true;
  const note = practicalValue(r, s, 'price', valueFor);
  assert.match(note.text, /assumed prices.*\$90 more.*22 hours.*20 hours/);
  assert.ok(note.refs.length >= 2);
  assert.equal(costEstimate(r, s, 'o1').total, 500);
  assert.equal(r.rows.price.o1.value, null);
  s.assumedPrices.o1 = 0;
  assert.equal(costEstimate(r, s, 'o1').total, 0);
  r.requirements = 'Must work with my workplace app';
  assert.equal(score(r, s).title, 'Check your requirements');
});
test('a housing report accepts an independently checked AI field with different units and prose', () => {
  const o = validateOptions(['Elm Apartment', 'Oak Apartment'].map((name) => ({ name })));
  const src = {
    id: 's1',
    optionId: 'o1',
    category: 'Provided website',
    title: o[0].name,
    excerpt: 'The unit has an interior living area of 710 square feet.'
  };
  const fact = { key: 'area', value: 710, quote: src.excerpt, optionId: 'o1', sourceId: 's1' };
  assert.equal(evaluate(o, 'housing', [src], date, [fact]).area.o1.value, 710);
  assert.equal(evaluate(o, 'housing', [src], date, [{ ...fact, value: 711 }]).area.o1.value, null);
});

test('pairs an independent benchmark only with the same measured method, version and conditions', () => {
  const make = (i, brightness = 200, version = 2) => {
    const quote =
      'We measured ' + (i + 8) + ' hours in Loop Test v' + version + ' at ' + brightness + ' nits.';
    const source = {
      id: 's' + i,
      optionId: 'o' + i,
      category: 'Independent review',
      url: 'https://www.pcmag.com/reviews/' + i,
      excerpt: quote
    };
    const test = {
      sourceId: source.id,
      optionId: source.optionId,
      test: 'Loop Test v' + version,
      quote,
      value: i + 8,
      unit: 'hours'
    };
    return { source, test };
  };
  const pair = (a, b) => validateAnalysis({ tests: [a.test, b.test] }, [a.source, b.source], []).pairedTests;
  assert.equal(pair(make(1), make(2)).length, 1);
  assert.equal(pair(make(1), make(2, 150)).length, 0);
  assert.equal(pair(make(1), make(2, 200, 3)).length, 0);
  const forged = make(2);
  forged.test.value = 11;
  assert.equal(pair(make(1), forged).length, 0);
});

test('a list of advertised sizes does not establish the base configuration', () => {
  const src = {
    id: 's1',
    optionId: 'o1',
    category: 'Official',
    title: 'iPhone 15',
    model: 'iPhone 15',
    excerpt: 'Available in 128, 256 and 512 GB.'
  };
  const cell = evaluate(options, 'phone', [src], date).capacity.o1;
  assert.equal(cell.value, null);
  assert.deepEqual(cell.configurations, [128, 256, 512]);
  assert.equal(cell.configurationClaims[0].sourceId, 's1');
});
test('opening older saved web evidence removes sibling sources and unconfirmed dates', async () => {
  const { recheckLegacy } = await import('../public/lib/local-report.js');
  const r = await replay();
  delete r.facts;
  r.sources[0].published = '2010-05-18';
  r.sources.push({ ...r.sources[1], id: 's9', title: 'iPhone 16e review' });
  const fixed = recheckLegacy(r);
  assert.equal(fixed.sources.length, 2);
  assert.equal(fixed.sources[0].published, null);
  assert.equal(fixed.rows.grams.o2.value, 170);
});

test('secondary source extraction follows the named parent section across tables and prose',async()=>{
  const {specRows,tableValue}=await import('../public/lib/spec-tables.js');
  const text=['## Atlas 4 specifications','### Design','| Specification | Atlas 4 |','| Weight | 6.00 ounces / 170 grams |','### Display','The Atlas 4 uses a 6.1-inch OLED display.','## Atlas 4 Pro specifications','### Design','| Weight | 195 grams |'].join('\n');
  const rows=specRows(text,'Atlas 4');
  assert.deepEqual(rows.map(q=>tableValue('grams',q)??tableValue('display',q)),[170,6.1]);
});

test('two measurements leave phone gaps; value and everyday use keep distinct search slots',async()=>{
  const {researchInterests,searchPlan,cacheCandidates}=await import('../public/lib/research-plan.js');
  const {alreadyCovered}=await import('../src/sources.js');
  const interests=researchInterests('Everyday personal use. Price-to-performance matters.');
  const jobs=searchPlan(options,'phone',interests);
  assert.equal(jobs.length,8);
  const stages=jobs.filter(j=>j.option.id===options[0].id);
  assert.deepEqual(stages.map(j=>j.stage),['specifications','price','review','owner']);
  assert.deepEqual(stages[3].domains,['reddit.com']);
  const src={id:'s1',optionId:'o1',title:'iPhone 15',model:'iPhone 15',category:'Official',
    excerpt:'Weight: 171 grams; Video playback: Up to 20 hours.'};
  for(const job of stages) assert.equal(alreadyCovered(job,[src],'phone'),false);
  const full=await replay();
  assert.equal(alreadyCovered(stages[0],full.sources,'phone'),true);
  assert.equal(alreadyCovered(stages[3],full.sources,'phone'),false);
  assert.ok(jobs.every(j=>cacheCandidates(options,'phone').some(other=>other.query===j.query)));
});

test('shopping questions and older phones do not count as ownership of the requested model',async()=>{
  const {replayFindings}=await import('../public/lib/observations.js');
  const mk=(id,title,excerpt)=>({id,model:'iPhone 16',category:'Community',optionId:'o2',title,excerpt});
  const sources=[mk('s1','How is your experience with the iPhone 16?',
    'I am deciding between the 15 and 16 (coming from an 11).'),
    mk('s2','I bought an iPhone 16 and found the change small.',
      'My iPhone XR still almost works like it was brand new.')];
  const stale=sources.map(s=>({sourceId:s.id,quote:s.excerpt}));
  assert.deepEqual(replayFindings(sources,stale).map(f=>f.quote),[sources[1].title]);
});
