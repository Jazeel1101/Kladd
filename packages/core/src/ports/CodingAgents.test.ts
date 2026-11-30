import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { agentTool } from "./CodingAgents";

describe("agentTool", () => {
  const double = agentTool({
    name: "double",
    description: "Doubles a number sent as text.",
    input: Schema.Struct({ value: Schema.NumberFromString }),
    run: ({ value }) => Effect.succeed({ text: String(value * 2), isError: false }),
  });

  it.effect("decodes the input once: what the check passes on, run decodes", () =>
    Effect.gen(function* () {
      const checked = yield* Effect.promise(() =>
        Promise.resolve(double.input["~standard"].validate({ value: "21" })),
      );
      assert.isUndefined(checked.issues);
      const result = yield* double.run("value" in checked ? checked.value : undefined);
      assert.deepStrictEqual(result, { text: "42", isError: false });
    }),
  );

  it.effect("answers input that doesn't decode as the agent's error", () =>
    Effect.gen(function* () {
      const result = yield* double.run({ value: 21 });
      assert.isTrue(result.isError);
    }),
  );
});
