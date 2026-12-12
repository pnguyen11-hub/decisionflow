# DecisionFlow release checks

Use only the decisionflow Worker and pnguyen11-hub/decisionflow repository.

1. Verify Cloudflare Settings → Build points to this repository and main. Check non-production builds are disabled before pushing development/decisionflow-v1. The asset script rejects a non-main Workers CI build as a second check.
2. Run npm test, npm run build and npx wrangler deploy --dry-run. Inspect the Git diff and all outgoing commits. Never commit keys, local databases, raw research logs or test reports.
3. Check deployed bindings by name. Keep AI and the shared SQLite Durable Object RESEARCH_USAGE (ResearchUsage, migration v1-research-usage). Preserve the existing ledger. No D1 database is needed.
4. Record the current production version. Get approval before merging or publishing. A main push may publish automatically. Ship with PUBLIC_RESEARCH off and verify /api/health reports liveResearch false. Check manual and saved reports.
5. For a separate approved activation, use the managed DecisionFlow widget restricted to decisionflow.pnguyen11.workers.dev. Set TURNSTILE_SITE_KEY and encrypted TURNSTILE_SECRET. Preserve the encrypted TAVILY_API_KEY. Confirm PUBLIC_ORIGIN matches the HTTPS origin. Recheck Workers Free and Tavily Free with overages and auto-upgrade off. Record FREE_PLANS_CHECKED_AT as the actual UTC verification time. Confirmation expires after seven days. Set PUBLIC_RESEARCH on only with approval. Keep secrets out of Git, build logs and chat.
6. Check health and the real Turnstile flow. Run one live comparison only if authorized. Check sources, quota records and the manual fallback. Health indicates configuration only.
7. For shutdown, return PUBLIC_RESEARCH to off in an approved release. Restore a known safe demo version if needed. Preserve SQLite state and do not undo migrations. Keep main aligned with the approved release.

Offline coverage includes simulated provider failures, concurrent starts, blocked direct requests, private allowance checks, saved evidence and manual fallback. These checks do not establish production connectivity or free-plan CPU headroom.

## Historical test notes

These results describe earlier builds. Use the checks above for release.

## Research engine verification

The original aggregate receipt showed eight searches, 17 sources, two options and a successful AI response. The old database held counters only. The full unsaved report could not be recovered. The iPhone regression uses reconstructed public specifications. It checks twelve source-backed cells and two unknown current prices. Recent captures can now be reused even if the report tab closes.

The old first screen submitted the second form automatically. The former AI action picked reading-order IDs. Parsing relied on short excerpts and narrow formats. The previous report also accepted a sibling model and a date without evidence on the spec page. The new checks cover the final-button action, duplicate IDs and overlapping requests, evidence recovery after an interrupted search, AI quote validation, model variants, unknown dates, matching test conditions, and hypothetical prices.

Run `npm test` and `python3 tests/private_http.py`. The Chromium research flow uses `python3 tests/research_browser.py` with Playwright and a local Chromium installation. All test provider responses are fixtures. No live comparison was authorized for this revision.

The current build passed 49 Node tests, five private HTTP tests, 45 Chromium checks in Qt WebEngine, and a separate Playwright run through the loopback server. That run verified zero research requests from Enter, refresh, going back, editing goals and synthetic submission. A double click produced one request. It also checked cached evidence after leaving an unsaved report, a $90 assumed premium, source citations and the mobile layout. The browser checks covered the existing light and dark color pairs, focus and keyboard access. Screen reader testing and real-provider behavior on this revision remain open.

## Earlier private research review

The new checks cover two-name web research without links or files, automatic phone and mixed-product criteria, a repeatable private session, both provider adapters, free-plan checks and credit limits that survive process restarts. Five HTTP integration tests send real HTTP messages through the loopback handler over local socket pairs and run the actual Worker subprocess against mocked upstreams. The browser test replays its response and verifies a names-only request and cited report. Run `python3 tests/private_http.py` alongside the existing Node and browser checks.

The provider tests use fixtures. A separate live check uses the signed-in local preview. Each submitted comparison writes an aggregate receipt. Viewing the balance leaves that receipt alone.

Quota tests independently cover the former 16-search block, earlier SQLite counters, UTC resets, a full ten-minute window, partial failures, explicit provider rejections and an uncertain response after dispatch. The browser checks show the remaining allowance in the form, a saved report snapshot, and the exact error on a refused request. Both the balance and research actions pass through the same protected local endpoint.

The research engine also processed excerpts from Apple’s published specs. It read the display size (6.1 inches for both phones), weight (171 g and 170 g), main camera (48 MP for both), video playback (up to 20 and 22 hours) and streamed playback (up to 16 and 18 hours). These checks used the source text directly and consumed no provider credits. [iPhone 15 specs](https://support.apple.com/en-us/111831) · [iPhone 16 specs](https://support.apple.com/en-us/121029)

## Earlier baseline checks

| Area | Result |
| --- | --- |
| Node 24.22.3 | 37 automated tests passed. The Worker tests used fake provider responses and a real in-memory SQLite database behind the storage adapter. |
| Browser | 45 checks passed in Chromium through Qt WebEngine 6.9.2, serving the project files from a private test origin. |
| Evidence | Tested two and three options, different decision types, ambiguous and incorrect MacBook editions, an incorrect excerpt model, rejected citations, conflicting values, incompatible units, missing storage and duplicate sources. |
| Scoring and cost | Tested priority changes, near ties, deal-breakers, budget, high-stakes limits, source-linked personal ratings, missing values, zero weights, and a switch in recommendation as the cost horizon changes. |
| Files | Read a generated text PDF and recognized text in a generated English PNG using the actual local readers. Checked rejected signatures, MIME mismatches, oversize inputs and excessive image dimensions. |
| Security and free use | Checked rejected access codes and origins, body limits, the retired test endpoint, concurrent reservations, provider failures, exhausted credits, output ID filtering and unsafe URL schemes. Source text is escaped in the UI. |
| Accessibility and design | Inspected light and dark screenshots and desktop, tablet and mobile layouts. Checked keyboard access to the skip link, focus after navigation and citations, internal table scrolling and 13 text-color pairs per theme at 4.5:1 or above. |
| Saved work | Checked local create, rename, search, reopen, refresh of the page, priority and scenario persistence, deletion, corrupted records, storage failure and matching recent evidence. |

The browser harness uses the project content security policy, with its private test scheme in place of the HTTP same-origin keyword. Tests did not call Tavily or Workers AI and did not involve a human tester. The contrast check covers the named color pairs. Screen reader use and a full accessibility audit remain open.

To reproduce the Node checks, run `npm test`. For browser checks, build the readers, install Python with PySide6, and run `python3 tests/browser.py`. The optional `--screens <directory>` argument saves local review images.

## Limits and follow-up

- Deployment, real account billing, production bindings, the live SQLite migration and a production research run still need verification after release approval.
- The conservative parser accepts specific units and explicit measurement labels. Real search excerpts can yield sparse results even when the linked page contains more detail. A partial report can show the evidence without giving a winner.
- USD is the supported currency for scores and totals. Unknown costs, taxes, utility charges or deposits can affect a decision. Check the cost basis shown in the report.
- Independent reviews and community excerpts are available for inspection. Experience labels describe individual excerpts. The app does not infer a population-wide consensus.
- Browser storage has a size limit and is specific to the current browser and origin. Image recognition is English-only. PDF extraction covers the first six text pages.
- For the next version, use real, consented comparisons to find the most common missed phrases and model names. Add each one with a source-backed regression test. Follow with screen-reader and mobile Safari testing.
- The student still needs to complete the six home-page writing prompts and record actual use and feedback.
