# AI Wrapped

A local dashboard with a daily activity calendar, monthly token or active-day bars, provider shares, streaks and an editable 1080 × 1920 PNG. The pixel lettering and ASCII sunset are drawn in code, inspired by [ascii.rest](https://ascii.rest).

## Run locally

Use Node 22.15+ with npm. Run `npm ci`, then `npm run dev`. Open the loopback address printed by Vite. For the compiled version run `npm run build` followed by `npm start`. Both commands enable local scans. Run `npx vite` instead to leave local scans disabled. Serve this on your own machine only. Do not expose the dev or preview server over a tunnel.

Choose the year, then **Connect providers**. A year without saved data shows labeled demo usage. The first successful import replaces that year's demo. Reconnecting replaces only that provider and year. Remove a saved source from **Manage providers**. Use the monthly chart selector to change the bar metric. **Customize** controls the caption, color and included stats. **Export card** downloads the current design.

## Sources

| Provider | Connection |
| --- | --- |
| Claude Code | Read local project logs or import JSONL |
| Codex | Read local sessions and archived sessions, including compressed logs, or import rollout JSONL |
| OpenCode | Read the local SQLite database or import session JSON |
| Cursor | Team admin API key or usage CSV |
| OpenAI | Organization admin key for completions usage |
| Anthropic | Organization admin key for message usage |
| Grok | xAI team management key for API billing analytics |
| Other | CSV, JSON or JSONL with usage records |

These connectors do not log in to personal chat subscriptions. API results may cover an entire organization and depend on access and retention. Avoid counting the same requests in both local logs and API totals. The API adapters are tested against fixtures. Live response formats can change.

An example CSV follows. Use one row per event or daily model total. Missing CSV request counts default to one per row.

```csv
date,model,tokens,requests
2026-02-10,example,8120,6
```

Local scans use the device timezone. API data and imported timestamps use UTC. Activity counts distinct days with recorded usage. The longest streak counts consecutive days within the selected year. Requests can represent model events, including multiple calls per user prompt. Legacy Anthropic reports lack request counts, so combined request totals can be partial. Token accounting, including cache treatment, varies by provider.

## Privacy and testing

File imports run in the browser. Local scans run on the local Node server after you choose a source. Admin keys pass through the server to the chosen provider for that sync and are not persisted. The browser stores daily model aggregates in local storage for this origin. Clear site data to remove all saved years. Review card contents before sharing.

Run `npm test` for fixture tests. Run `npm run smoke` for a Chromium check of filters, customization, downloads, mobile layout, CSV import and persistence. Set CHROMIUM to a browser executable or install Playwright Chromium with `npx playwright install chromium`.

Provider icons come from LobeHub Icons under the [MIT license](public/icons-license.txt).

## Personalizing a card

Choose the first and last month in Activity or Customize. The graph shows both months in full and keeps the year's color scale. Other metrics and charts still describe the entire year. Select January and December to reset the range.

Customize offers nine backgrounds. The original sunset uses the accent color. The eight additional scenes are stills from [ascii.rest](https://ascii.rest/) by bas3line under the [MIT license](public/ascii-rest-license.txt). Run `npm run scenes` with Chromium to regenerate them locally. The Tagline ideas menu includes usage-based suggestions and editable captions.
