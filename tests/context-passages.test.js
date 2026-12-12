import test from 'node:test';
import assert from 'node:assert/strict';
import {stagedAnalysis} from '../src/staged-analysis.js';

test('unpriced options reach extraction, and contextual ranges never become scores',async()=>{
  const options=[{id:'o1',name:'Elm Plan'},{id:'o2',name:'Oak Plan'}];
  const quote='Annual estimates range from $180 to $320 depending on enrollment.';
  const sources=options.map(o=>({optionId:o.id,id:'s'+o.id.slice(1),category:'Provided website',
    title:o.name,model:o.name,excerpt:quote,scopeSections:[{text:quote,heading:'',anchor:''}],localIdentity:{contextOnly:true}}));
  let calls=0;
  const ai={run:async(_,req)=>{
    calls++;
    const input=JSON.parse(req.messages[1].content);
    assert.equal(input.evidence[0][4],quote);
    return {response:{selected:['C1']}};
  }};
  const r=await stagedAnalysis(sources,options,'service',ai,null,[]);
  assert.equal(calls,2);
  assert.equal(r.facts.length,0);
  assert.deepEqual(r.evidenceNotes.map(n=>[n.kind,n.sourceId,n.scope]),[['Range','s1','related source only'],['Range','s2','related source only']]);
  assert.equal(r.analysisStatus.rejected,0);
});
