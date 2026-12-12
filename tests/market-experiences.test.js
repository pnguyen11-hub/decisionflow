import test from 'node:test';
import assert from 'node:assert/strict';
import {marketSources} from '../public/lib/market.js';
import {splitGoals} from '../public/lib/local-report.js';
import {replayFindings} from '../public/lib/observations.js';
test('US documents use country rather than language and deduplicate translations',()=>{
 const sources=['en-au','en-gb','es-us','en-us'].map(region=>({category:'Official',url:'https://example.com/'+region+'/doc'}));
 assert.deepEqual(marketSources(sources,'laptop'),[sources[2]]);
 assert.deepEqual(marketSources(sources,'housing'),sources);
});
test('filter retail directories while preserving specific offers',()=>{
 const sources=['/s?k=a','/c/kp/item','/ip/item/123'].map(path=>({category:'Marketplace',url:'https://example.com'+path}));
 assert.deepEqual(marketSources(sources,'tablet'),[sources[2]]);
});
test('keep written limits alongside a soft value goal',()=>{
 assert.deepEqual(splitGoals('Daily use','price-performance; Must allow pets'),{context:'Daily use; price-performance',requirements:'Must allow pets'});
});
test('omit review introductions and retain firsthand issues',()=>{
 const s=[{category:'Independent review',excerpt:'We start off with a performance test.'},{category:'Community',excerpt:'I found the noise difficult to sleep through.'}];
 assert.deepEqual(replayFindings(s).map(f=>f.quote),[s[1].excerpt]);
});
