// A schema-shaped empty extraction exercises the local rule-based recovery.
export function aiFixture(input) {
  const properties=input.response_format.json_schema.properties;
  if(properties.status) return {response:{status:'ready',facts:[]}};
  if(properties.selected) return {response:{selected:[]}};
  if(properties.facts) return {response:{facts:[],unknowns:properties.unknowns.items.enum}};
  const [first,second,third]=properties.first.enum;
  return {response:{first,second,third}};
}
