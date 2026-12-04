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
        const [air,pro,community]=await Promise.all([
          search(env,"MacBook Air (13-inch, M4, 2025) Tech Specs",["support.apple.com"]),
          search(env,"MacBook Pro (14-inch, M4, 2024) Tech Specs base M4",["support.apple.com"]),
          search(env,"MacBook Air M4 versus MacBook Pro base M4 real owner experiences",["reddit.com"])
        ]);
        const exactAir=air.filter(r=>/MacBook Air\s*\(13-inch,\s*M4,\s*2025\)/i.test(r.title)&&/Tech Specs/i.test(r.title));
        const exactPro=pro.filter(r=>/MacBook Pro\s*\(14-inch,\s*M4,\s*2024\)/i.test(r.title)&&/Tech Specs/i.test(r.title));
        return json({air:exactAir,pro:exactPro,community,requestedSearches:3});
      } catch(error) {return json({error:error instanceof Error && /^Search service returned HTTP \d+$/.test(error.message)?error.message:"Search request failed"},502);}
    }
    return env.ASSETS.fetch(request);
  }
};
