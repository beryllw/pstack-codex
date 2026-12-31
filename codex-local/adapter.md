# pstack on Codex

Apply this host mapping to every pstack skill, playbook, worker brief and example. The active user's scope, Codex permissions and repository instructions govern the entire run. Treat upstream names as descriptions of roles and operations.

## Entry and execution

- Resolve the package root from this file, `docs/harness/codex.md`, two levels up. Resolve slash commands such as `/why` by reading the sibling `skills/why/SKILL.md` directly. In user-facing instructions use the installed skill selector (for example `$pstack:poteto-mode`). Start a new task by selecting the skill again.
- Use the current file, search, shell and patch tools. Use the plan tool if available or maintain a checklist in the conversation. Use the host's question tool or ask in chat when a decision is necessary.
- Use the real test, CLI or browser surface for verification. Use installed equivalents for `control-ui`, `control-cli`, `deslop` or skill creation. If a required surface is unavailable, name the gap and leave its verdict unverified.
- A playbook step does not grant permission to change scope. In analysis and review, leave code unchanged. Only commit, push, open or merge PRs, post messages, schedule work, clean up resources or invoke external providers when authorized. Omit unrequested delivery steps and report the local result.

## Delegation

- Map Cursor's `Task` to the host's native subagent tool when available and authorized. Use the host's actual model and effort by default. Ignore Cursor model IDs, budgets and `pstack-models.mdc`. Honor explicit user overrides only when supported. Setup is optional and session-only. Each panel entry consumes a separate agent slot. Respect the user's budget and host limits, and report reduced coverage.
- For `poteto-agent`, pass the installed absolute paths to this mapping, `agents/poteto-agent.md`, `skills/poteto-mode/worker.md` and `skills/poteto-mode/SKILL.md`. For `comment-sicko`, pass this mapping and `agents/comment-sicko.md` with the scoped diff. These are role prompts. Use native delegates without registering global roles.
- Omit Cursor-only tool arguments. Give each agent the goal, allowed files, starting revision, permissions, evidence and expected output. Codex agents may share the checkout. Separate concurrent writes by worktree or disjoint paths. Keep read-only tasks read-only and inspect the resulting diff.
- Wait for actual results, then verify each claim. If delegation is unavailable, do the feasible work locally and identify missed independent checks. Multiple runs on one provider are not cross-provider judgment. Skip the Arena cross-judge with a clear note when no different provider is available. Never substitute an external CLI automatically.

## Host boundaries

- Ignore Cursor setup and custom-mode instructions in upstream guides. Use project `.agents/skills/` for new project skills only when requested. Do not write Cursor rules or global configuration. For history tasks use only authorized conversation tools or supplied transcripts. Do not search Cursor or Codex session stores or run the Cursor worktree history audit as a Codex safety check.
- Cloud-only operations, Cursor Automations, Bugbot startup and `/loop` are unavailable here. Do not start background monitors as substitutes. Use existing authorized checks and PR discussions where appropriate. Never call a skipped or inconclusive check a pass.
