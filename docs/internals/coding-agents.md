# Coding agents

`CodingAgents` (`packages/core/src/ports/CodingAgents.ts`) runs one prompt on the student's own coding agent, on their login and plan. The caller picks the agent and the model, and Kladd holds no key. Its only implementation is `CodingAgentsAcp` (`packages/infra/src/agents`), which speaks ACP through `@agentclientprotocol/sdk`. Each agent is one entry in `acpAgents`. Today the summary is its only caller (`summary-agent.md`).

- **The student's CLI, Kladd's adapters.** Claude Code and Codex speak ACP through `@agentclientprotocol/claude-agent-acp` and `@agentclientprotocol/codex-acp`. Both ship in apps/desktop's `dependencies` and run on Electron as Node (`ELECTRON_RUN_AS_NODE`). They run the student's own `claude` (`CLAUDE_CODE_EXECUTABLE`) or `codex` (`CODEX_PATH`), so the agent runs with the student's own settings, and Claude Code with telemetry, error reporting and auto-update off. The CLIs bundled with the adapters are left out by `ignoredOptionalDependencies` in `pnpm-workspace.yaml`. OpenCode speaks ACP itself (`opencode acp`).
- **The model** is set with the session's ACP `model` config option. The Claude adapter takes a full ID such as `claude-sonnet-5-5` and maps it to its alias (`sonnet`).
- **Allowed, not asked.** The student is never asked anything: Kladd answers every permission request with its allow option. This was a deliberate trade for running any ACP agent (2026-11-30). Before it, Claude Code ran in a sandbox through its own SDK, with Kladd checking every path it touched.
- **Tools** (`agentTool`) are one MCP server that Kladd serves over the ACP connection itself (MCP-over-ACP). Claude Code and Codex support it. OpenCode only takes HTTP MCP servers, so it gets no tools, and the caller's `prompt` is told which tools arrived.
- **Files the agents leave.** Each `AcpAgent` lists the folders it leaves in its working folder, such as Claude Code's `.claude/`. They are removed after the run, unless they were there before it.

Checked on 2026-11-30 with Claude Code 2.1.325, Codex 0.172.0 and OpenCode 2.4.1: each ran a summary prompt on a synthetic session to the end. Claude Code and Codex called `frame_at`.
