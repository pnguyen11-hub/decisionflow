# DecisionFlow

A research workspace for comparing two to four options. Enter two names to search the web and compare the results. You can also add links or notes and see how your priorities affect the report. Built by Phu Thanh Nguyen for BMIS 235.

## Try it privately

On this Mac, double-click **Preview.command**. On the first launch, Terminal asks you to connect Tavily and Cloudflare Workers AI. Use a Tavily Free account with pay-as-you-go off and a Workers Free account. Enter the Tavily API key, Cloudflare account ID and account-scoped Workers AI API token in the hidden prompts. The launcher can remember this connection in Mac Keychain. Use **Workers AI > Use REST API** in the Cloudflare dashboard for the token and account ID. The production Worker’s existing encrypted secrets and bindings stay in Cloudflare.

To open the recovered iPhone comparison on this Mac, double-click **Open-Recovered.command**. It reads the JSON from the adjacent recovered-research folder, opens the normal report tabs, and disables provider access. For another report run `python3 Preview.command --recovered /path/to/report.json`.

The launcher opens a one-use sign-in link on 127.0.0.1. In that browser, enter two names such as **iPhone 15** and **iPhone 16**, then choose **Review criteria and cost**. Enter goals or deal-breakers if you wish. The final **Research these options** button shows the maximum cost above it. Only activating that button starts a run. Enter, navigation, preference edits and refresh do not start research. Links, files and notes are optional. Manual-only mode appears only when you have added notes. With no provider connection, the app explains the setup step and still offers the labeled sample. The launcher uses port 4174 if the old preview already occupies port 4173. Each port has its own browser library.

[Open Tavily](https://app.tavily.com/) · [Cloudflare account and token instructions](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)

For a fresh checkout, use Python 3 for the preview and Node 22.13+ for the build and tests. The basic website works before installing the document readers. To enable them and run the project:

```sh
npm install --ignore-scripts
npm run build
npm test
python3 Preview.command
```

Text PDFs, PNGs and JPEGs are processed in the browser using locally served assets. The size limit is 5 MB, with up to six PDF pages or 12 megapixels per image. Image recognition currently supports English. Check the extracted text, name and source date before continuing. A scanned PDF without a text layer needs a screenshot or manual transcription. Files and personal notes stay on the device.

## Working features

- Phone, tablet, laptop, headphone, smartwatch, TV, housing, transport, service and general comparisons. The app selects criteria from the option names. Mixed electronics share cost and weight. Base M4 MacBook comparisons include Thunderbolt 4 and separate web and streaming battery tests. Phone comparisons use display, storage, camera and separate video playback measures.
- Protected, streamed web research through Tavily, with cited fact extraction and short findings from Workers AI. A separate, public sample works without a key.
- Source-linked measurements, excerpt inspection, unknowns, conflicts, community accounts, review findings and budget checks.
- Weighted priorities, source-linked personal assessments, cost assumptions, and a one-to-120-month time horizon.
- Local save, reopen, rename, search and delete. The same options and profile can reuse saved web evidence up to seven days old. Refreshing older evidence is an explicit action.
- Responsive light, dark and system appearances. All six course writing placeholders are in `public/index.html` for the student to complete.

## Private live testing

The Python launcher serves assets from loopback and runs the Node Worker adapter for each authorized research request. An exact Host and Origin check and an HttpOnly, SameSite session cookie protect the endpoint. Both providers use fixed HTTPS destinations. Uploaded files and personal goals stay in the browser. API keys and the Cloudflare account ID stay in the backend. The launcher does not create a public Worker, tunnel or preview URL.

Before web research, the private adapter checks Tavily’s free plan, remaining account and key credits, and paid overage settings. It pauses if it cannot confirm the free allowance. Setup also requires confirmation of Workers Free. Two options with no stated goals use at most four combined Tavily credits. Price, performance and everyday-use goals can raise that maximum to eight. A selective basic Extract batch, when useful, replaces a search slot rather than adding to the limit. Before the first uncached Search or Extract, a short Workers AI request must produce readable structured output. The daily allowance must cover readiness, one bounded extraction per option and one short insight selection. Completed stages are saved and reused.

Private testing allows 120 combined Tavily credits per UTC day, 800 per UTC month, six starts per ten-minute window, 64 AI calls and a conservative 8,000-Neuron ceiling per UTC day. The remaining 2,000 Neurons are not allocated to DecisionFlow. Open **Private testing allowance** on the comparison form to see the remaining counts and local reset times. Checking the balance reads local counters and the last provider snapshot. A missing snapshot is labeled. An authorized new search checks the account again. Tavily’s account and key balances show when they were checked. A report keeps the allowance at the time it was made.

The AI ledger reserves each bounded stage before paid research, settles the verified provider-reported Neurons, and releases only undispatched slots. Missing usage, timeouts and expired dispatched slots retain their full estimates. Expired undispatched reservations are recovered after ten minutes. Reservations and settlement are atomic across sessions; a stage cannot dispatch twice. Earlier day's records are preserved, including recent uncertain charges across midnight. Legacy call totals are preserved and current-day legacy Neurons require verified receipts; unaccounted legacy charges block live AI until reconciled or reset. Tavily uses the existing counters and refund rules. Opening a report costs nothing.

Before live AI, confirm the **whole account's** current UTC-day Neurons used in the Terminal launcher, Workers Free, and that other AI workloads are paused. The local budget conservatively adds the account-wide reading to local charges and reservations, even when those figures may overlap. It never reduces the day's highest confirmed reading. Confirmations expire after 15 minutes or at the UTC reset. This is a manual account check, not a provider analytics API or a guarantee against unreported concurrent outside-account activity. Reopen the launcher to refresh it. No Cloudflare configuration or credentials are changed.

For scripted private use, the same server credentials and `DECISIONFLOW_FREE_ONLY=1` are required, along with a fresh server-side `DECISIONFLOW_AI_ACCOUNT_SNAPSHOT` (the launcher supplies it). Without current confirmation, live AI is blocked; cached-only reports remain available. Interactive setup uses Mac Keychain if you choose to remember it. To replace that local connection, run `python3 Preview.command --setup`. To forget it, remove the item named `com.decisionflow.private-research.v1` in Keychain Access. No sign-in is needed to view the sample.

A local SQLite file in `~/.decisionflow-private/` holds usage counters, hashed request keys and a bounded seven-day public evidence cache across restarts. The optional diagnostic readout in `last-run.json` records a timestamp, HTTP status, successful Tavily calls, whether Workers AI responded, and the number of sources and matched options in a completed report. A local limit refusal also records which counter stopped the request. It contains neither the comparison names nor the provider credentials. The private adapter reports provider connection or quota errors in the page. An unavailable AI response can still leave a usable sourced report.

Choose **Rebuild from saved searches** for offline extraction. Choose **Retry Workers AI with saved searches** to authorize up to one extraction per option plus one short insight-selection call using the saved evidence. Completed stages are reused automatically. Both modes prohibit new searches. The private database retains stage receipts, including provider-reported credits and AI Neurons when available. Unconfirmed charges are labeled. For an offline command-line replay, run `node scripts/replay-cache.js 'iPhone 15' 'iPhone 16'` with Node 22.13 or later. Set `DECISIONFLOW_USAGE_DB` to replay a private SQLite backup.

## How the research works

1. The Worker checks the access code, request size, origin and public URL format. The search adapter sends only the option name and public website hints to a fixed Tavily endpoint. It never directly fetches a user-supplied URL.
2. The search plan begins with a short exact-name query. It checks roughly three quarters of the specification rows before skipping a general follow-up. Search slots can also check current prices, independent testing and firsthand owner accounts when the goals call for them. Cached results, including earlier query formats, are checked first. Each comparison plans at most eight combined Tavily credits. Use cached Search and Extract content first. If a missing criterion can plausibly be recovered from a reliable result URL, at most one basic Extract batch covers up to four distinct URLs (one target per option). Full Markdown is preserved and processed by the same model-scoped validator, with successful raw extracts cached for seven days. The optional batch uses one of the original slots and may replace a generic follow-up. Targeted pricing queries and the first requested review/owner queries keep their slots. The provider charges one credit per five successful basic URL extractions; reserve one internally even when a successful partial batch reports zero. Refund only confirmed no-charge failures. No advanced extraction or automatic retries. Duplicate URLs or repeated excerpts for the same option are retained once.
3. Each retained source has an option ID, title, category, excerpt, URL, retrieval time and publication date when known. Official, community, marketplace, known review, user-supplied and other sources have distinct labels. A source outside the known publisher list stays visible with a lower level of trust.
4. A numerical claim needs a supported label, unit and measurement basis in the source excerpt. Its source ID must belong to the option. Web battery and video streaming have separate rows. Optional SSD sizes cannot set base storage. Unknown, mismatched or conflicting values cannot enter the ranking.
5. The app keeps approach and limits visible. A price without a publication date within 90 days stays out of scoring. A dated user-reviewed entry remains labeled as supplied evidence. Workers AI proposes structured facts in one bounded request per option, using short IDs for retained passages. The engine checks the exact quote, option, unit and measurement basis, then calculates differences and selects practical insights from checked candidates. The short model response selects IDs only. Failed stages leave a program-generated summary; saved evidence and successful stages can be reused independently. Owner comments remain individual accounts. A benchmark pair requires the same publisher, test, unit and recorded conditions.
6. Before processing, each successful search saves up to four public results, including fuller page text when supplied. Repeated searches use this cache for seven days. Validated analysis can also be reused. The browser keeps the last three public reports for same-option reuse, including when Save report was skipped. The client adds any reviewed local notes and computes a report. Unmatched source text remains available to read. Sample sources and resident notes are fictional and are labeled throughout.

A report stores its version, mode, date, options, sources, per-criterion rows, warnings and context. A row cell contains the value, evidence status, reason and supporting claims. Each claim records its source ID and exact quote. A saved record includes the report and its local settings. Local storage is scoped to this browser and origin. Clearing browser data removes saved records.

## How fit and cost are calculated

Only criteria available for every option can enter the weighted average. Each option gets 100 for matching the best value. Otherwise, the criterion score is 100 times one minus its absolute gap from the best divided by the largest value in the row, with a minimum denominator of one. Importance ranges from zero to five. Missing values are excluded.

A recommendation requires at least half the selected weight to have comparable evidence. A difference under four points is shown as a close call. A budget or deal-breaker can exclude an option or hold the recommendation until confirmed. High-stakes decisions receive a request for professional review. Users can also mark a decision as high-stakes themselves.

For selected criteria such as commute, price and task time, confirm that the route, configuration or task is equivalent. The optional personal assessment uses the same one-to-five scale across all options and requires a supporting source for each one.

A scenario sums the known purchase or upfront charge, monthly charges times the horizon, and any extra costs entered by the user. Refundable deposits and unspecified costs are excluded. A missing main cost yields an unknown total. A scenario can start with a hypothetical price even when the current price is unknown. Assumed prices stay in the scenario. Goals suggest initial weights. Requirements keep a recommendation pending until checked. A value-focused report needs comparable prices. Users can include the total in fit after confirming the assumed cost coverage. The underlying evidence stays available in Comparison.

## Free use and deployment

The source review found 1,000 free Tavily credits per month, one credit per basic search, 100,000 free Worker requests per day, and 10,000 free AI neurons per day. SQLite Durable Objects are available on Workers Free. The project caps its own use below the provider search allowance. The account owner should verify the account is on Workers Free and Tavily Free with pay-as-you-go off before approving release. The code cannot inspect those account billing settings.

Official references: [Tavily credits](https://docs.tavily.com/documentation/api-credits), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

The Worker uses the existing encrypted bindings `TAVILY_API_KEY`, `DECISIONFLOW_ACCESS_CODE`, and the existing `AI` binding. One SQLite Durable Object, `RESEARCH_USAGE`, checks headroom before a run, holds a lock for matching options, and charges individual calls as they are dispatched. A confirmed rejection or a known failure before connecting returns the search allowance. A timeout after dispatch remains counted. The private preview uses the same evidence cache protocol and separate local caps.

| Environment setting | Default maximum |
| --- | ---: |
| MONTHLY_SEARCH_CAP | 800 combined Tavily credits per UTC month |
| DAILY_SEARCH_CAP | 24 combined Tavily credits per UTC day |
| TEN_MINUTE_RUN_CAP | 3 authorized runs per fixed 10-minute window |
| DAILY_AI_CAP | Existing public cap of 4 calls per UTC day (private preview uses 64) |

The settings can lower these ceilings. Zero disables the corresponding allowance. The app makes no automatic background calls. Other applications using the same provider account can use part of its free quota.

**Release gate.** The development branch is for private review. The custom Workers build stops non-main CI builds before asset preparation. The production workflow remains the existing GitHub `main` integration and Wrangler deploy command. After the owner approves merging and public deployment, the reviewed change can enter `main`. The build must install package dependencies, generate the local readers, and apply the checked-in SQLite migration. Keep the existing secrets and AI binding. After deployment, check `/api/health`, open the public sample, and run one authorized comparison. Confirm its excerpts and model IDs against the original sources before classroom testing.

## Verification and remaining work

See [REVIEW.md](REVIEW.md) for the executed checks and release limits. The retired prototype test page points to the comparison workspace. Its old API route returns 410 so it cannot bypass the shared allowance.
