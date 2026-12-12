import test from 'node:test';
import assert from 'node:assert/strict';
import {collect} from '../src/sources.js';
import {localIdentity} from '../src/local-identity.js';
const o={id:'o1',name:'Maple Court Apartments Denver',url:''};
const official={title:'Maple Court | Denver, CO',url:'https://maplecourt.com',raw_content:'# Maple Court\n123 N Elm St, Denver, CO 80201\nStudy rooms available.'};
test('location-qualified name uses an address and domain; wrong address and city are excluded',()=>{
  const sources=[],diagnostics=[],now='2026-12-10';
  const wrong={title:'Maple Court apartments Denver CO',url:'https://example.com/other',raw_content:'# Maple Court\n999 W Oak St, Denver, CO 80201'};
  const city={...wrong,url:'https://example.com/othercity',raw_content:'# Maple Court\n123 N Elm St, Boulder, CO 80301'};
  collect([wrong,official,city],o,now,sources,[o],{diagnostics,profile:'housing'});
  assert.equal(sources.length,1);
  assert.equal(sources[0].url,'https://maplecourt.com/');
  assert.ok(diagnostics.some(d=>/address conflicts/.test(d.reason)));
  assert.equal(localIdentity(city,o),null);
});
test('transport routes do not inherit the address requirement and electronic identity stays strict',()=>{
  assert.equal(localIdentity(official,{name:'Use Uber rides in Spokane'}),null);
  assert.equal(localIdentity(official,{name:'Lenovo ThinkPad T14 Gen 6 AMD'}),null);
});
test('transport action names retain exact vehicle identity as context only',()=>{
  const car={id:'o1',name:'Buy a used 2021 Toyota Corolla car',url:''};
  const item={title:'2021 Toyota Corolla',url:'https://example.com/vehicle',raw_content:'# 2021 Toyota Corolla\nPurchase price: USD 10000'};
  const sources=[];
  collect([item],car,'2026-12-10',sources,[car],{profile:'transport'});
  assert.equal(sources.length,1);
  assert.equal(sources[0].localIdentity.contextOnly,true);
});
