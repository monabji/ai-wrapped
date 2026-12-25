# AI Wrapped

See how much you used AI coding tools in 2026, and make a card to share. It runs at [tokenflex.codes](https://tokenflex.codes).

![The tokenflex.codes start page with an example card](docs/home.png)

## Get your card

Run this with Node 18 or newer.

```sh
curl -fsSL https://tokenflex.codes/connect.mjs | node --input-type=module
```

On Windows PowerShell, use `irm` in place of `curl -fsSL`.

The command finds the coding tools you use, reads their usage and opens the site with your numbers loaded. It sends no chats. These work in the terminal, in editors, in the Claude and Codex desktop apps and through T3 Code:

- Claude Code, Codex, Grok Build (formerly Cursor), Grok Bot, Gemini CLI, Antigravity, OpenCode, Mistral Vibe and Grok CLI
- GitHub Copilot, Cline, Roo Code, Kilo Code and Zed
- Amp, Droid, Goose, Kimi Code, Qwen Code, Pi, OpenClaw, Hermes and Muse Code

To read only some of them, add their names: `node --input-type=module - codex antigravity`.

If Codex is signed in, it also asks Codex for your account's daily totals, which cover deleted logs and other computers.

Antigravity, OpenCode, Goose, Hermes, Zed and parts of Copilot, Kilo Code and OpenClaw keep their usage in a database. Reading it needs Node 22.13 or newer, or the `sqlite3` command, which macOS includes. On Windows with WSL, run the command inside WSL to read both sides.

If you don't have Node, click **Choose folder** on the site and pick `.claude`, `.codex`, `.gemini`, `.vibe` or `.grok`.

Grok Build and Grok Bot keep your usage online, in one account. If you are signed in to Grok Build, the command asks cursor.com for it. Newer versions of the app encrypt that login, and the command doesn't try to unlock it. In that case it tells you to download the CSV from [your dashboard](https://cursor.com/dashboard/usage) and click **Import usage**. Since October 2026 that file can lack Grok Bot and accounts on the shared Grok subscription. Importing also works for usage files from other tools.

## What you get

A dashboard with your total tokens, active days, longest streak, monthly usage and top models.

![Dashboard with an activity calendar, monthly chart, providers and top models](docs/dashboard.png)

A card in three sizes that you can save as a PNG, GIF or video. You can change the background, tagline and accent color.

![Card editor with a preview, a month picker and tabs for background, stats and text](docs/card.png)

The screenshots use made-up data.

## Run it on your computer

You need Node 22.15 or newer.

```sh
npm ci
npm run dev
```

Open the address it prints. This version can also scan your local logs and fetch usage with an admin API key from a Grok Build team, OpenAI, Anthropic or xAI. Keep it on your own machine. Don't expose it through a tunnel.

## Privacy

- Your browser reads imported files and keeps daily totals per model in local storage. Clear the site data to remove them.
- The connect command puts those totals after the `#` in the link. Browsers don't send that part to the server.
- To load Grok Build usage, the command sends the login saved by the app to cursor.com and nowhere else. It doesn't store or change it. To leave Grok Build out, name the tools you want.
- The local version passes admin keys to the provider and doesn't save them.
- The public site logs each image export with the time, button, card size and whether this browser exported before. If you came from a tagged link such as `?from=reddit`, it also logs that visit and tag, and the tag with each export. It stores no IP address or usage data.

## Good to know

- Claude Code deletes its logs after 30 days. The connect command fills in older days from its saved stats and prompt history, so your streak and active days can still cover the year. It reads only the times from the prompt history.
- T3 Code remembers the usage of logs it has read. The command uses that for logs that were deleted since.
- Importing again keeps the days whose logs were deleted since your last import.
- Mistral Vibe, Droid, Goose, Hermes and Zed save one total per session, so a session counts on the day it started.
- Kiro, Windsurf and Crush aren't supported. Crush saves the cost of a chat but no reliable token counts, and Kiro mostly saves credits.
- Token totals from the saved stats are estimates. Days that only appear in the prompt history count as active but have no tokens.
- To keep full logs from now on, set `cleanupPeriodDays` to `365` in `~/.claude/settings.json`.
- You can add several accounts. Don't import the same usage twice, for example from both local logs and an API.
- A usage CSV looks like this.

  ```csv
  date,model,tokens,requests
  2026-02-10,example,8120,6
  ```

## Ask your coding agent

The site has a prompt you can copy so your agent makes the PNG for you. From a checkout, run `npm run flex -- --year 2026`. This needs Chrome or Chromium.

## Development

| Command                | What it does                              |
| ---------------------- | ----------------------------------------- |
| `npm test`             | Runs the tests                            |
| `npm run smoke`        | Checks the app in Chromium                |
| `npm run build:public` | Builds the hosted site into `dist/hosted` |
| `npm run analytics`    | Opens a local dashboard of site traffic   |

## Credits

Color scenes are from [ascii.rest](https://ascii.rest) by bas3line ([MIT](public/ascii-rest-license.txt)) and [ASCII Magic](https://www.ascii-magic.com/ascii) ([MIT](public/ascii-magic-license.txt)), including a photo by [César Couto](https://unsplash.com/photos/ZGx6vRlEySY) on Unsplash. Provider logos are from LobeHub Icons ([MIT](public/icons-license.txt)).
