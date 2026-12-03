# Arkon (English)

Arkon is a free, open-source AI coding agent for VS Code and the Arkon editor. You describe what you want; **Claude** plans, **Codex** implements (with **Grok** helping on small tasks), and you review every change before pushing it to GitHub. You can also work 100% locally with **Ollama** or **LM Studio**.

Set the language in *Settings › Language* (Auto, Español, English). AI replies follow the same language.

**Highlights**
- **Eyes:** after visual changes, Arkon screenshots the app on desktop, tablet and mobile, records console/network errors and horizontal overflow, and Codex fixes what looks wrong. `/ver` also runs terminal programs and shows their output.
- **Claude Code & Codex compatible:** install skills from GitHub (`/skill <url>`), set up MCP connectors once for both (`/conector`), reuse your Claude Code plugins and custom `/commands`, unify AGENTS.md and CLAUDE.md.
- **Local AI & private mode:** detect Ollama/LM Studio, download models with one click, plan and code locally; or bring your own OpenRouter, Gemini or DeepSeek key (stored encrypted).
- **Editor features:** local Tab autocomplete, inline edit (`Ctrl+Alt+K`), code review (`/pr`), semantic code search (`/buscar`), parallel tasks in separate git worktrees (`/paralelo`).
- **Safety:** your own accounts, keys never leave your machine, `.env` and key files are never sent, every change can be undone, updates are verified with SHA-256.

Everyone uses their own Claude, Codex and Grok accounts. If Arkon saves you time, you can support it on [GitHub Sponsors](https://github.com/sponsors/A-L-Z).

The full documentation is in Spanish: [README.md](README.md).
