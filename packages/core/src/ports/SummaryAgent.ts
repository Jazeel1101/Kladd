import type { AgentActivity, SummaryFailed } from "@kladd/domain";
import { Context, type Effect } from "effect";

/**
 * Port: an LLM agent that reads one finished session folder and writes its `summary.md`
 * (GLOSSARY: "oppsummering"). It may read Kladd's data folder and nothing else on the Mac, and
 * reach no server but its LLM's. One implementation per agent in packages/infra.
 * Test double: SummaryAgentTest in ../testing.
 */
export class SummaryAgent extends Context.Service<
  SummaryAgent,
  {
    /**
     * Writes `summary.md` in `folder`, telling `onActivity` of each file the agent reads or edits;
     * fails without the agent, its login, or the file.
     */
    readonly summarize: (
      folder: string,
      onActivity: (activity: AgentActivity) => Effect.Effect<void>,
    ) => Effect.Effect<void, SummaryFailed>;
  }
>()("kladd/core/SummaryAgent") {}
