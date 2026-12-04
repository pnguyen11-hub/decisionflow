export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({status: "ok", backend: true}, {headers: {"Cache-Control": "no-store"}});
    }
    return env.ASSETS.fetch(request);
  }
};
