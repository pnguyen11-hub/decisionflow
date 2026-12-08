# DecisionFlow

A research workspace for comparing two to four options. Start with two names, add public links or review text from a document, then inspect a report and test your priorities. Built by Phu Thanh Nguyen for BMIS 235.

## Try it privately

On this Mac, open **Preview.command** in the project folder. Choose **Explore a report** to try a fictional housing comparison, or **Start a comparison** to compare your own reviewed notes. The preview runs on your computer at port 4173. Keep the terminal window open while using it.

For a fresh checkout, use Python 3 for the preview and Node 22.13+ for the build and tests. The basic website works before installing the document readers. To enable them and run the project:

```sh
npm install --ignore-scripts
npm run build
npm test
python3 Preview.command
```

Text PDFs, PNGs and JPEGs are processed in the browser using locally served assets. The size limit is 5 MB, with up to six PDF pages or 12 megapixels per image. Image recognition currently supports English. Check the extracted text, name and source date before continuing. A scanned PDF without a text layer needs a screenshot or manual transcription. Files and personal notes stay on the device.

## Working features

- Housing, devices, transport, services and general comparisons, with an editable decision type.
- Protected, streamed web research through Tavily, with optional source selection by Workers AI. A separate, public sample works without a key.
- Source-linked measurements, excerpt inspection, unknowns, conflicts, community accounts, review findings and budget checks.
- Weighted priorities, source-linked personal assessments, cost assumptions, and a one-to-120-month time horizon.
- Local save, reopen, rename, search and delete. The same options and profile can reuse saved web evidence up to seven days old. Refreshing older evidence is an explicit action.
- Responsive light, dark and system appearances. All six course writing placeholders are in `public/index.html` for the student to complete.

## How the research works

1. The Worker checks the access code, request size, origin and public URL format. The search adapter sends only the option name and public website hints to a fixed Tavily endpoint. It never directly fetches a user-supplied URL.
2. The search plan gives each identifiable option a primary-source search and a review search. Remaining slots can cover community experience and pricing. Each comparison reserves at most eight basic searches. Duplicate URLs or repeated excerpts for the same option are retained once.
3. Each retained source has an option ID, title, category, excerpt, URL, retrieval time and publication date when known. Official, community, marketplace, known review, user-supplied and other sources have distinct labels. A source outside the known publisher list stays visible with a lower level of trust.
4. A numerical claim needs a supported label, unit and measurement basis in the source excerpt. Its source ID must belong to the option. Web battery and video streaming have separate rows. Optional SSD sizes cannot set base storage. Unknown, mismatched or conflicting values cannot enter the ranking.
5. The app keeps approach and limits visible. A price without a publication date within 90 days stays out of scoring. A dated user-reviewed entry remains labeled as supplied evidence. AI can select up to three existing source IDs for reading order. It cannot supply figures or write the recommendation.
6. The client adds any reviewed local notes and computes a report. Unmatched source text remains available to read. Sample sources and resident notes are fictional and are labeled throughout.

A report stores its version, mode, date, options, sources, per-criterion rows, warnings and context. A row cell contains the value, evidence status, reason and supporting claims. Each claim records its source ID and exact quote. A saved record includes the report and its local settings. Local storage is scoped to this browser and origin. Clearing browser data removes saved records.

## How fit and cost are calculated

Only criteria available for every option can enter the weighted average. Each option gets 100 for matching the best value. Otherwise, the criterion score is 100 times one minus its absolute gap from the best divided by the largest value in the row, with a minimum denominator of one. Importance ranges from zero to five. Missing values are excluded.

A recommendation requires at least half the selected weight to have comparable evidence. A difference under four points is shown as a close call. A budget or deal-breaker can exclude an option or hold the recommendation until confirmed. High-stakes decisions receive a request for professional review. Users can also mark a decision as high-stakes themselves.

For selected criteria such as commute, price and task time, confirm that the route, configuration or task is equivalent. The optional personal assessment uses the same one-to-five scale across all options and requires a supporting source for each one.

A scenario sums the known purchase or upfront charge, monthly charges times the horizon, and any extra costs entered by the user. Refundable deposits and unspecified costs are excluded. A missing main cost yields an unknown total. An adjustment changes only the scenario. Users can include the total in fit after confirming the assumed cost coverage. The underlying evidence stays available in Comparison.

## Free use and deployment

The source review found 1,000 free Tavily credits per month, one credit per basic search, 100,000 free Worker requests per day, and 10,000 free AI neurons per day. SQLite Durable Objects are available on Workers Free. The project caps its own use below the provider search allowance. The account owner should verify the account is on Workers Free and Tavily Free with pay-as-you-go off before approving release. The code cannot inspect those account billing settings.

Official references: [Tavily credits](https://docs.tavily.com/documentation/api-credits), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

The Worker uses the existing encrypted bindings `TAVILY_API_KEY`, `DECISIONFLOW_ACCESS_CODE`, and the existing `AI` binding. One SQLite Durable Object, `RESEARCH_USAGE`, reserves the whole plan before any external call. Its checks run in one transaction across Worker instances. Unused reservations from interrupted runs remain charged to the local cap. An unavailable ledger blocks the search. Provider quota errors stop the run. An unavailable AI selection can still yield an evidence report.

| Environment setting | Default maximum |
| --- | ---: |
| MONTHLY_SEARCH_CAP | 800 basic searches per UTC month |
| DAILY_SEARCH_CAP | 24 basic searches per UTC day |
| TEN_MINUTE_RUN_CAP | 3 authorized runs per fixed 10-minute window |
| DAILY_AI_CAP | 4 small source-selection calls per UTC day |

The settings can lower these ceilings. Zero disables the corresponding allowance. The app makes no automatic background calls. Other applications using the same provider account can use part of its free quota.

**Release gate.** The development branch is for private review. The custom Workers build stops non-main CI builds before asset preparation. The production workflow remains the existing GitHub `main` integration and Wrangler deploy command. After the owner approves merging and public deployment, the reviewed change can enter `main`. The build must install package dependencies, generate the local readers, and apply the checked-in SQLite migration. Keep the existing secrets and AI binding. After deployment, check `/api/health`, open the public sample, and run one authorized comparison. Confirm its excerpts and model IDs against the original sources before classroom testing.

## Verification and remaining work

See [REVIEW.md](REVIEW.md) for the executed checks and release limits. The retired prototype test page points to the comparison workspace. Its old API route returns 410 so it cannot bypass the shared allowance.
