function json(data, status = 200) {
  return Response.json(data, {status, headers: {"Cache-Control":"no-store"}});
}
async function search(env, query, domains) {
  const response = await fetch("https://api.tavily.com/search", {
    method:"POST",
    headers:{"Authorization":"Bearer "+env.TAVILY_API_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({query,include_domains:domains,search_depth:"basic",max_results:5,include_answer:false,include_raw_content:false,auto_parameters:false}),
    signal:AbortSignal.timeout(20000)
  });
  if(!response.ok) throw new Error("Search service returned HTTP "+response.status);
  const data=await response.json();
  return (Array.isArray(data.results)?data.results:[]).slice(0,5).map(r=>({title:String(r.title||""),url:String(r.url||""),content:String(r.content||"").slice(0,3000)}));
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") return json({status:"ok",backend:true});
    if (url.pathname === "/api/research-test") {
      if(request.method!=="POST") return json({error:"POST required"},405);
      if(!env.TAVILY_API_KEY||!env.DECISIONFLOW_ACCESS_CODE) return json({error:"Server secrets not configured"},503);
      if(request.headers.get("Authorization")!=="Bearer "+env.DECISIONFLOW_ACCESS_CODE) return json({error:"Invalid access code"},401);
      try {
        const [official,community]=await Promise.all([
          search(env,"Apple MacBook Air M4 13-inch 2025 vs MacBook Pro 14-inch base M4 2024 official technical specifications",["apple.com"]),
          search(env,"MacBook Air M4 versus MacBook Pro base M4 real owner experiences",["reddit.com"])
        ]);
        return json({official,community,requestedSearches:2});
      } catch(error) {return json({error:error instanceof Error && /^Search service returned HTTP \d+$/.test(error.message)?error.message:"Search request failed"},502);}
    }
    return env.ASSETS.fetch(request);
  }
};
