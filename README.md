# AI Wrapped

A local dashboard with a daily activity calendar, monthly line and bar charts, provider and model shares, streaks and an editable PNG card in three sizes. The terminal interface uses [ascii.rest](https://ascii.rest) banners, dividers and animated pieces. Usage charts render character traces and shaded block glyphs from the selected data.

## Run locally

Use Node 22.15+ with npm. Run `npm ci`, then `npm run dev`. Open the loopback address printed by Vite. For the compiled version run `npm run build` followed by `npm start`. Both commands enable local scans. Run `npx vite` instead to leave local scans disabled. Serve this on your own machine only. Do not expose the dev or preview server over a tunnel.

AI Wrapped covers 2026 only. Connect or import a source to see the dashboard and export a card. Reconnecting replaces only the chosen account for that provider and year. Remove a saved source from **Manage providers**. Use the monthly chart selector to change the bar metric. **Customize** and **Share card** open the card, with its size, caption, color, included stats and share buttons.

## Sources

| Provider    | Connection                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------- |
| Claude Code | Read local project logs or import JSONL                                                       |
| Codex       | Read local sessions and archived sessions, including compressed logs, or import rollout JSONL |
| OpenCode    | Read the local SQLite database or import session JSON                                         |
| Cursor      | Team admin API key or usage CSV                                                               |
| OpenAI      | Organization admin key for completions usage                                                  |
| Anthropic   | Organization admin key for message usage                                                      |
| Grok        | xAI team management key for API billing analytics                                             |
| Other       | CSV, JSON or JSONL with usage records                                                         |

These connectors do not log in to personal chat subscriptions. API results may cover an entire organization and depend on access and retention. Avoid counting the same requests in both local logs and API totals. The API adapters are tested against fixtures. Live response formats can change.

### Older Claude Code history

Claude Code deletes transcripts after 30 days unless `cleanupPeriodDays` is raised in `~/.claude/settings.json`. For days without transcripts, the connector and **Choose folder** use the daily model totals in `~/.claude/stats-cache.json`. Claude Code writes that file when its `/usage` Stats tab is opened, so days deleted before then are lost. The file can overcount. With at least three days present in both places, the older days are scaled to match the transcripts, otherwise they are used as they are. Either way they are estimates and have no request counts or time bands.

### Multiple accounts

Local Codex and Claude Code scans combine every account folder: `~/.codex`, `~/.claude`, `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and siblings named like `~/.codex-work` or `~/.claude_personal`. For folders elsewhere, set `TOKENFLEX_CODEX_HOMES` or `TOKENFLEX_CLAUDE_HOMES` to a list separated by `:` (`;` on Windows). Accounts that share one folder are already counted together.

For API keys, usage exports or logs copied from another computer, open the provider and choose **Add another account**. Identical data is rejected, but partly overlapping exports of one account would count twice. The CLI accepts `--file` and `--cursor` more than once.

An example CSV follows. Use one row per event or daily model total. Missing CSV request counts default to one per row.

```csv
date,model,tokens,requests
2026-02-10,example,8120,6
```

Local scans use the device timezone. API data and imported timestamps use UTC. Activity counts distinct days with recorded usage. The longest streak counts consecutive days within the selected year. Requests can represent model events, including multiple calls per user prompt. Legacy Anthropic reports lack request counts, so combined request totals can be partial. Token accounting, including cache treatment, varies by provider.

## Analytics dashboard

`npm run analytics` opens a private dashboard at http://127.0.0.1:4747 with image exports, visitors, connect command runs, speed and robot traffic for tokenflex.codes. It listens on this computer only and reads Cloudflare with your `wrangler login` (or `CLOUDFLARE_API_TOKEN`).

The public site counts image exports through `worker.js`, which stores the time, the button used, the card size and whether this browser exported before. It stores no IP address, identifier or usage data. Before that counter is deployed, the dashboard estimates exports from how many devices downloaded the image maker script.

## Privacy and testing

File imports run in the browser. Local scans run on the local Node server after you choose a source. Admin keys pass through the server to the chosen provider for that sync and are not persisted. The browser stores daily model aggregates in local storage for this origin. Clear site data to remove all saved years. Review card contents before sharing.

Run `npm test` for fixture tests. Run `npm run smoke` for a Chromium check of filters, customization, downloads, mobile layout, CSV import and persistence. Set CHROMIUM to a browser executable or install Playwright Chromium with `npx playwright install chromium`.

The dashboard, connection dialog and share card use SVG provider logos from LobeHub Icons under the [MIT license](public/icons-license.txt).

## Sharing a card

Cards come as Post (1080 × 1350), Wide (1600 × 900) and Story (1080 × 1920). Neither X nor Instagram lets a website attach an image to a post. On a computer **Post to X** copies the image and opens a prefilled post to paste it into, and **Post to Instagram** downloads the card and opens Instagram. On phones both open the share sheet with the image attached. The prefilled text only mentions numbers shown on the card. Wide cards switch to Post for Instagram.

The start page shows an example card built from made-up numbers in `sample.js`. It is replaced by your own card once usage is connected. Phones get **Send to my laptop** instead of the terminal command.

## Personalizing a card

Choose the first and last month separately for Activity and Monthly usage, either on the dashboard or in Customize. Both endpoints are inclusive. The activity calendar uses square cells and keeps the year's color scale. The monthly chart defaults to a line and can switch to bars. Select January and December to reset either range.

The summary, provider shares and top three models cover the selected year and provider filter. Model rankings combine matching model names across providers. Each percentage uses all tokens in the selection, including those outside the top three.

**Customize your card** prompts you to connect or import usage first. Your design is saved in this browser. Customize offers 87 framed scenes, in a Color and a Monochrome tab, for the dashboard and vertical export. Aurora Fjord is the default. The accent color follows the wallpaper until you pick one of the 15 accent colors. Tick Match wallpaper to follow it again. Choose Planet, Galaxy, Rocket, Lighthouse or one of the other line-art scenes for live ASCII animation. Use the arrows under the scene to switch, or pause the animation. The dashboard respects reduced motion. PNG uses a fixed frame. Every scene except the original Sunset is animated, and **Download GIF** saves 12 seconds that start from that frame. **Download video** saves the same as a 30 fps MP4 (WebM where the browser cannot encode H.264). Both use the selected Post, Wide or Story resolution. The original sunset and live scenes use the accent color. The two Clawd scenes are drawn in `clawdScenes.js`. The other 34 color scenes come from [ascii.rest](https://ascii.rest/) by bas3line under the [MIT license](public/ascii-rest-license.txt). Each has a saved still, and its animation is fetched when it plays. Scenes newer than the npm release are copied unchanged into `vendor/ascii.rest`. Run `npm run scenes` with Chromium to draw missing stills, or `npm run scenes -- edge-orbit` to redraw one. The Tagline ideas menu includes usage-based suggestions and editable captions.

## Reading the highlights

The calendar summary follows the Activity range. For shorter ranges, space permitting, the bars beside the calendar show tokens per active day for each weekday. Missing days do not lower those averages. Peak date and most-used weekday use total tokens. Weekend share counts Saturday and Sunday tokens. The ten biggest days appear as a share only after 30 active dates. Monthly leaders are ranked by tokens within each month, including the partial current month.

New local scans also aggregate tokens into four six-hour intervals in device time. The dashboard shows coverage for these scans, and Customize can swap the monthly chart for a time-of-day chart. Rescan older local sources to get this breakdown. Files and remote sources contribute to annual totals but do not supply time bands. The chart describes token usage, including unattended agents.

## Static hosting

Run `npm run build:public` and upload only the contents of `dist/hosted` to your static host. For Cloudflare Pages Direct Upload, zip those contents with index.html at the archive root. Rebuild after local builds, which reset dist. This variant accepts user-selected files in the browser, omits API key forms and server-side scans, and prints tokenflex.codes in the footer on exported cards. No secrets are required. The only server code is the export counter. Keep third-party scripts away from pages that process private files.

### One-command connect

The hosted page shows one command to copy: `curl -fsSL https://tokenflex.codes/connect.mjs | node --input-type=module` (`irm` instead of `curl` on Windows). It scans Claude Code, Codex, Gemini CLI and OpenCode, then opens the site with the results loaded. Untick tools on the page to leave them out, or add `- claude codex` by hand. Totals per day and model travel in the URL fragment, which browsers do not send to the host, and the page removes it on arrival. Over SSH the command prints the link instead. Node 18+ works. Node 22.15+ is needed for compressed Codex logs and OpenCode. **Choose folder** is the alternative without Node: it reads `.claude`, `.codex` or `.gemini` in the browser and skips compressed logs. Forked Codex sessions are only de-duplicated exactly by the command.

`npm run build:public` bundles `connect.mjs` into `dist/hosted`. On an origin other than tokenflex.codes the page adds its address to the command. When running locally, **Connect everything** does the same with one click, and the command is shown below it. The command needs `npm run build:public` to have run once.

## AI Wrapped agent export

Run `npm run build:public` to bundle the hosted app, skill and agent package. The site offers a copyable prompt pointing to its own `/skill.md`. For local development build the package before starting Vite. Rebuild after changes. For direct use from a checkout, run `npm run flex -- --year 2026`. It requires Node 22.15+ and Chrome or Chromium (set CHROMIUM to the executable if needed). The renderer intercepts requests locally and never needs to contact the live site. The command refuses to overwrite an existing PNG.

Automatic scanning covers Claude Code, Codex, OpenCode and Gemini CLI. Gemini uses session JSON and JSONL under ~/.gemini/tmp. To use one provider pass `--provider gemini`, `claude`, `codex` or `opencode`. Use `--cursor usage.csv` to add a Cursor export. To render a single exported file, pass `--provider antigravity --file usage.csv` or `--provider other --file usage.json`. Additional provider labels accept normalized usage files with dates, model names, token totals and optional request counts. Raw Antigravity databases and consumer account sign-in are unsupported.
