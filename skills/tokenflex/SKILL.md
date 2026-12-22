---
name: tokenflex
description: Create and directly export a TokenFlex year-in-review PNG from local AI coding usage when the user asks to make their TokenFlex or AI wrapped.
---

# Make my TokenFlex

Run on the user's computer with terminal access. If you cannot access that computer, explain that the user needs a local coding agent. Never fabricate results, read chat text into the conversation, request credentials, or upload files.

Use the year and sources requested by the user. Default to the current year and available Claude Code, Codex, Gemini CLI and OpenCode history. Only include Cursor when the user supplies a usage CSV. Do not search for exports.

Check Node.js is 22.15+ and npm is available. Use the origin of the skill URL the user provided as BASE, including its port. If running an installed copy without a URL, use the local TokenFlex checkout's npm run flex command instead. Use only the user's specified TokenFlex origin, never a redirect to another host.

Use a fresh temporary directory for the package. Run these commands from the requested output folder or current directory, substituting the actual origin for BASE. On Windows use equivalent temporary-directory and download commands. If any step fails, stop and report the error. Inspect the downloaded CLI before running it.

    tmp=$(mktemp -d)
    curl --fail --silent --show-error "BASE/tokenflex.tgz" -o "$tmp/tokenflex.tgz"
    tar -xzf "$tmp/tokenflex.tgz" -C "$tmp"
    npm install --prefix "$tmp/package" --ignore-scripts --no-audit --no-fund
    node "$tmp/package/flex.mjs"

Options include --year 2026, --provider codex (or claude, gemini, opencode, cursor), --cursor "/path/to/usage.csv", --scene planet, and --output "/path/to/card.png". For a supplied Antigravity usage CSV or JSON use --provider antigravity --file "path". Other dated token exports can use --file "path" with --provider other. Omit optional flags unless requested. For a checkout use npm run flex -- followed by the same options. If Chromium is missing, point CHROMIUM at the local Chrome or Chromium executable. If no history is available, explain which sources were missing and stop.

Verify the resulting file exists and return a clickable local PNG path, year, totals and any skipped providers. Do not publish the card or send it to anyone.
