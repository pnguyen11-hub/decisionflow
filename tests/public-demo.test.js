import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {archive} from '../public/lib/demo.js';
import {validReport} from '../public/lib/storage.js';
import {marketPage} from '../public/lib/market.js';
test('public entry never touches provider bindings or secrets',async()=>{
 const env=new Proxy({},{get(){assert.fail('unexpected binding access')}});
 for(const action of ['research','retry-analysis','replay','allowance']){
   const res=await worker.fetch(new Request('https://example.org/api/research',{method:'POST',body:JSON.stringify({action})}),env);
   assert.equal(res.status,403);
 }
});
test('archive has cited measurements and no purchase prices',()=>{
 const r=archive();
 assert.ok(validReport(r));
 for(const key of ['grams','playback','streamed'])for(const o of r.options)
   assert.ok(r.rows[key][o.id].claims.length);
 assert.equal(r.rows.price.o1.value,null);
 assert.ok(marketPage('https://example.com/en-lamr/doc','headphones','Official').reason);
});
