# FindYourFit V1.1 Beta

Your options. Your priorities. Your decision.

A comparison tool by Phu Thanh Nguyen for BMIS 235 at Gonzaga University.

[Home](https://decisionflow.pnguyen11.workers.dev/) · [Compare options](https://decisionflow.pnguyen11.workers.dev/#new) · [Classroom presentation](https://decisionflow.pnguyen11.workers.dev/presentation.html)

## Try it without live research

- [Saved phone comparison](https://decisionflow.pnguyen11.workers.dev/#archive/overview) uses selected manufacturer ratings. Follow a citation, then enter two hypothetical prices under What-if. The example includes no current offers or owner reviews.
- [Housing demo](https://decisionflow.pnguyen11.workers.dev/#demo) uses fictional listings and resident notes. Move a priority slider or test a monthly rent limit.
- Compare two to four options with your own notes. Files are read in the browser. Saving a report keeps it in that browser, so avoid using a shared device for personal information.

## Reading the results

Basic measurements count filled cells. Priority-weighted coverage counts the importance of comparable criteria, with related measurements grouped to avoid double-counting. The report may withhold a winner when important evidence is missing, conflicting or conditional. What-if prices are assumptions. Confirm terms, current prices and suitability yourself.

When available, live research is limited to two public options and requires a security check. One comparison runs at a time. The next visitor can start as soon as it finishes, including on the same Wi-Fi, if there is enough free capacity. Refreshes, availability checks and saved demos use no research allowance. Only enter information suitable for public search. Research can miss details, individual experiences are not representative, and AI selections are checked against source material. The app handles calculations and scoring locally. The saved examples and manual comparison remain available when research is paused.

## Source and checks

This repository contains the public app, Cloudflare Worker, asset preparation and synthetic regression tests. Use Node 22.19 or newer.

```sh
npm install --ignore-scripts
npm run build
npm test
```

The build copies the local PDF and OCR dependencies into the public assets and validates the separate classroom and homepage problem statements. Only the public asset directory is served. Provider credentials stay on the server. Research needs a valid, time-limited free-plan confirmation, the operator switch, the configured site origin, Turnstile, Workers AI and the shared SQLite-backed Durable Object. No credentials are needed for the example reports or tests.
