// Upper estimate at the tested Llama rates. Token count is bounded conservatively
// by request bytes plus protocol overhead, and each completion has a hard cap.
export const maxRequestBytes=24000;
const neurons=output=>Math.ceil(((maxRequestBytes+512)*4119+output*34868)/1000000);
export function aiBudget(optionCount,readiness=true) {
  return {calls:optionCount+1+(readiness?1:0),neurons:optionCount*neurons(900)+neurons(128)+(readiness?neurons(80):0)};
}
