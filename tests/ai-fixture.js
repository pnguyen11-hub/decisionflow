import {possibleLinks} from '../public/lib/interpretation.js';
// A schema-shaped empty extraction exercises the local rule-based recovery.
export function aiFixture(input) {
  const properties=input.response_format.json_schema.properties;
  if(Object.keys(properties).every(k=>/^o\d$/.test(k))){
    return {response:Object.fromEntries(Object.entries(properties).map(([k,schema])=>
      [k,aiFixture({response_format:{json_schema:schema}}).response]))};
  }
  if(properties.status) return {response:{status:'ready',facts:[]}};
  if(properties.selection)return {response:{selection:properties.selection.enum[0]}};
  if(properties.relation)return {response:possibleLinks(JSON.parse(input.messages[1].content).evidence)[0]};
  if(properties.selected) return {response:{selected:[]}};
  if(properties.facts) return {response:{facts:[],unknowns:properties.unknowns.items.enum}};
  const [first,second,third]=properties.first.enum;
  return {response:{first,second,third}};
}
