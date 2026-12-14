// Upper estimate at the tested Llama rates. Token count is bounded conservatively
// by request bytes plus protocol overhead, and each completion has a hard cap.
export const maxRequestBytes=24000;
export const dailyNeuronCap=8000;
export const publicEstimateCap=4760;
export const freeNeuronLimit=10000;
const neurons=output=>Math.ceil(((maxRequestBytes+512)*4119+output*34868)/1000000);
// Larger private comparisons share the same two extraction slots. No
// option is omitted, and every evidence ID is checked inside its own group.
export function extractionGroups(ids){
  return ids.length>2?[ids.slice(0,2),ids.slice(2)]:ids.map(id=>[id]);
}
export function aiBudgetSlots(optionIds,readiness=true) {
  const slots=[
    ...(readiness?[{key:'readiness',maxTokens:80}]:[]),
    ...extractionGroups(optionIds).map(([id])=>({key:'fact:'+id,maxTokens:900})),
    {key:'insights',maxTokens:128}
  ];
  return slots.map(s=>({...s,estimate:neurons(s.maxTokens)}));
}
export function aiBudget(optionCount,readiness=true) {
  const slots=aiBudgetSlots(Array.from({length:optionCount},(_,i)=>'o'+(i+1)),readiness);
  return {calls:slots.length,neurons:slots.reduce((n,s)=>n+s.estimate,0)};
}
