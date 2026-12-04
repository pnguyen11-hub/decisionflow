# DecisionFlow

BMIS 235 project prototype for comparing options using research and personal priorities.

## Deployment

Cloudflare Workers deploys the `main` branch with `npx wrangler deploy`. Static assets are in `public/` and the Worker entry point is `src/worker.js`.

After deployment, open `/api/health` to verify that the backend is running. Store the Tavily key only as an encrypted Cloudflare runtime secret named `TAVILY_API_KEY`. Do not commit keys to GitHub.

Live research is not implemented yet.
