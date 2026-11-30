# Summary agent

When a session's folder is finished (`finishSession`), `SummaryAgentLive` (`packages/infra/src/summary`) asks one coding agent, through `CodingAgents` (`coding-agents.md`), to write `summary.md` in that folder. The agent and model are `summaryAgent` in `packages/domain/src/Summary.ts`: Claude Code with `claude-sonnet-5-5`, which is good with images and easy on the student's plan. No other agent is tried. If the agent fails or writes no `summary.md`, the summary fails with `SummaryFailed`, which is logged with the agent's reason, and the student logs without a summary.

- **`frame_at(clip, t)`** is the agent's one tool: `VideoFrames` (`kladd-capture frame`) saves `clips/<clip>/frames/<t>.jpg`, and the agent reads it. An agent that gets no tools gets instructions without it.
- **Write only `summary.md`.** The prompt tells the agent this, and nothing enforces it (`coding-agents.md`).
- **Retried until logged.** A folder without `summary.md` counts as unfinished until the session is logged. If Kladd quits or the summary fails, its partial `summary.md` is removed and the summary runs again at the next launch. A logged session, or one that has `summary.md`, is never summarized again. Folders are finished one at a time, so one is never summarized twice at once.

Checked on 2026-11-30 on a synthetic session: Claude Code with `claude-sonnet-5-5` called `frame_at`, described the frame and wrote a Norwegian `summary.md`.
