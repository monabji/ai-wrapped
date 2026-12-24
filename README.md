# AI Wrapped

See how much you used AI coding tools in 2026, and make a card to share. It runs at [tokenflex.codes](https://tokenflex.codes).

![The tokenflex.codes start page with an example card](docs/home.png)

## Get your card

Run this with Node 18 or newer.

```sh
curl -fsSL https://tokenflex.codes/connect.mjs | node --input-type=module
```

On Windows PowerShell, use `irm` in place of `curl -fsSL`.

The command reads your Claude Code, Codex, Gemini CLI and OpenCode usage and opens the site with your numbers loaded. It sends no chats. If Codex is signed in, it also asks Codex for your account's daily totals, which cover deleted logs and other computers. OpenCode and compressed Codex logs need Node 22.15 or newer.

If you don't have Node, click **Choose folder** on the site and pick `.claude`, `.codex` or `.gemini`. For other tools, such as Cursor, click **Import usage** and add a usage file.

## What you get

A dashboard with your total tokens, active days, longest streak, monthly usage and top models.

![Dashboard with an activity calendar, monthly chart, providers and top models](docs/dashboard.png)

A card in three sizes that you can save as a PNG, GIF or video. You can change the background, tagline and accent color.

![Card editor with size, background, tagline and color options](docs/card.png)

The screenshots use made-up data.

## Run it on your computer

You need Node 22.15 or newer.

```sh
npm ci
npm run dev
```

Open the address it prints. This version can also scan your local logs and fetch usage with an admin API key from Cursor, OpenAI, Anthropic or xAI. Keep it on your own machine. Don't expose it through a tunnel.

## Privacy

- Your browser reads imported files and keeps daily totals per model in local storage. Clear the site data to remove them.
- The connect command puts those totals after the `#` in the link. Browsers don't send that part to the server.
- The local version passes admin keys to the provider and doesn't save them.
- The public site logs each image export with the time, button, card size and whether this browser exported before. It stores no IP address or usage data.

## Good to know

- Claude Code deletes its logs after 30 days. The connect command fills in older days from its saved stats and prompt history, so your streak and active days can still cover the year. It reads only the times from the prompt history.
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

Color scenes are from [ascii.rest](https://ascii.rest) by bas3line ([MIT](public/ascii-rest-license.txt)). Provider logos are from LobeHub Icons ([MIT](public/icons-license.txt)).
