# Development review

## Executed checks

| Area | Result |
| --- | --- |
| Node 24.22.3 | 28 automated tests passed. The Worker tests used fake provider responses and a real in-memory SQLite database behind the storage adapter. |
| Browser | 37 checks passed in Chromium through Qt WebEngine 6.9.2, serving the project files from a private test origin. |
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
