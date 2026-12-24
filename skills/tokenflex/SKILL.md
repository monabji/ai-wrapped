---
name: ai-wrapped
description: Create and directly export a 2026 AI Wrapped year-in-review PNG from local AI coding usage when the user asks to make their AI Wrapped.
---

# Make my AI Wrapped

Run on the user's computer with terminal access. If you cannot access that computer, explain that the user needs a local coding agent. Never fabricate results, read chat text into the conversation, request credentials, or upload files.

Only 2026 is supported. Use the requested sources, defaulting to every tool with history on this computer: Claude Code, Codex, Grok Build (formerly Cursor), Grok Bot, Gemini CLI, Antigravity, OpenCode, Mistral Vibe, Grok CLI, GitHub Copilot, Cline, Roo Code, Kilo Code, Amp, Droid, Goose, Kimi Code, Qwen Code, Pi, OpenClaw, Hermes, Zed and Muse Code. Usage from T3 Code and the desktop apps is included in these. Grok Build and Grok Bot usage (both are --provider grokbuild) is loaded from cursor.com with the login its app saved on this computer. If the command says it could not read that login, include Grok Build only when the user supplies a usage CSV, which can lack Grok Bot and newer plans since October. Do not search for exports.

Local Codex and Claude Code scans include all account folders such as ~/.codex-work. If the user keeps an account elsewhere, set TOKENFLEX_CODEX_HOMES or TOKENFLEX_CLAUDE_HOMES to its path. Repeat --cursor or --file to combine exports from several accounts.

Check Node.js is 22.15+ and npm is available. Use the origin of the skill URL the user provided as BASE, including its port. If running an installed copy without a URL, use the local AI Wrapped checkout's npm run flex command instead. Use only the user's specified AI Wrapped origin, never a redirect to another host.

Use a fresh temporary directory for the package. Run these commands from the requested output folder or current directory, substituting the actual origin for BASE. On Windows use equivalent temporary-directory and download commands. If any step fails, stop and report the error. Inspect the downloaded CLI before running it.

    tmp=$(mktemp -d)
    curl --fail --silent --show-error "BASE/tokenflex.tgz" -o "$tmp/tokenflex.tgz"
    tar -xzf "$tmp/tokenflex.tgz" -C "$tmp"
    npm install --prefix "$tmp/package" --ignore-scripts --no-audit --no-fund
    node "$tmp/package/flex.mjs"

Options include --year 2026, --provider codex (or claude, grokbuild, gemini, antigravity, opencode, mistral, grok, copilot, cline, roocode, kilocode, amp, droid, goose, kimi, qwen, pi, openclaw, hermes, zed, muse), --cursor "/path/to/usage.csv", --scene planet, --size post (1080 × 1350 for feeds), wide (1600 × 900 for X and LinkedIn) or story (1080 × 1920, the default), and --output "/path/to/card.png". For a usage CSV or JSON from one of these tools add --file "path" to its --provider. Other dated token exports can use --file "path" with --provider other. Omit optional flags unless requested. For a checkout use npm run flex -- followed by the same options. If Chromium is missing, point CHROMIUM at the local Chrome or Chromium executable. If no history is available, explain which sources were missing and stop.

Verify the resulting file exists and return a clickable local PNG path, year, totals and any skipped providers. Do not publish the card or send it to anyone.
