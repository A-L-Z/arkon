# Arkon (English)

Arkon is a free, open-source AI coding agent for VS Code and the Arkon editor. You describe what you want; **Claude** plans, **Codex** implements (with **Grok** helping on small tasks), and you review every change before pushing it to GitHub. You can also work 100% locally with **Ollama** or **LM Studio**.

Set the language in *Settings › Language* (Auto, Español, English). AI replies follow the same language.

**Highlights**
- **Several projects without stopping work:** each project's tasks run in Arkon's background engine. The Home button saves and closes the project; open another in the same window while the first one keeps working. Home shows what each one is doing and notifies you.
- **Live AI and course correction:** see which file Codex reads, edits and which command it runs; type and press *Correct now* to redirect it mid-task without losing its work.
- **Spec mode and long runs:** requirements → design → tasks (you approve each), then Codex does the tasks one by one. *Long run* keeps going without asking, but stops on sensitive changes.
- **Automations:** on save (security, tests or an AI task), labeled GitHub issues → branch + PR, and Actions failure alerts.
- **Pull requests:** list, per-file diff with inline comments, AI review you curate and publish (comment, approve, request changes).
- **ACP agents:** Gemini CLI, Goose, OpenCode, Qwen Code, Claude Code/Codex adapters or any Agent Client Protocol agent, limited to the project's files.
- **Next edit with Tab**, chat search (Ctrl+F), Mermaid diagrams and tables, and *Report a problem* without personal data.
- **Eyes:** after visual changes, Arkon screenshots the app on desktop, tablet and mobile, records console/network errors and horizontal overflow, and Codex fixes what looks wrong. `/ver` also runs terminal programs and shows their output.
- **Claude Code & Codex compatible:** install skills from GitHub (`/skill <url>`), set up MCP connectors once for both (`/conector`), reuse your Claude Code plugins and custom `/commands`, unify AGENTS.md and CLAUDE.md.
- **Local AI & private mode:** detect Ollama/LM Studio, download models with one click, plan and code locally; or bring your own OpenRouter, Gemini or DeepSeek key (stored encrypted).
- **Home screen:** the Arkon editor greets you by name and asks which project you're working on today, with your local and GitHub projects one click away.
- **GitHub projects:** sign in with `/github`, browse your and your organizations' repositories, create new ones from a template, open them online without downloading (push with one commit, a new branch or a pull request) or clone them.
- **Security shield, current versions and design:** the AIs get secure-coding rules, your exact library versions and the project's design direction; every change is security-checked, `/seguridad` audits the project, its Git history and dependencies (using Semgrep, Gitleaks and OSV-Scanner when installed), can run an AI audit of permissions, payments and personal data, and exports a report; and the Eyes rate the design so it doesn't look AI-made.
- **Lightweight local AI:** Arkon checks your computer and recommends a model that won't slow it down (`qwen2.5-coder:3b` on an 8 GB Mac, 7B on 16 GB). With small models, Arkon's own agent picks the files, splits the task into short steps, edits one file at a time, checks syntax and feeds any error back to the model. Light mode leaves CPU cores free and unloads the model when idle.
- **Editor features:** local Tab autocomplete, inline edit (`Ctrl+Alt+K`), code review (`/pr`), semantic code search (`/buscar`), parallel tasks in separate git worktrees (`/paralelo`).
- **Safety:** your own accounts, keys never leave your machine, `.env` and key files are never sent, every change can be undone, updates are verified with SHA-256.

Everyone uses their own Claude, Codex and Grok accounts. If Arkon saves you time, you can support it on [GitHub Sponsors](https://github.com/sponsors/A-L-Z).

The full documentation is in Spanish: [README.md](README.md).
