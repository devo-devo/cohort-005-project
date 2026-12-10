import { describe, expect, it } from "vitest";
import { decideHandoff, decideSpecQueue } from "../index.server";

const buildable = { mode: "implement" as const, ticket: 47 };

describe("decideHandoff", () => {
  it("closes a shipped child and hands its PR to review", () => {
    expect(decideHandoff(buildable, "shipped")).toEqual({
      action: "hand-to-review",
      ticket: 47,
      addLabels: [],
      removeLabels: ["agent:in-progress"],
    });
  });

  it("parks a failed child and asks the chain to survey again", () => {
    expect(decideHandoff(buildable, "failed")).toEqual({
      action: "park",
      ticket: 47,
      addLabels: ["agent:blocked"],
      removeLabels: ["agent:in-progress"],
    });
  });

  it("lets an independent ticket proceed after a failure is parked", () => {
    const failed = decideHandoff(buildable, "failed");

    const next = decideSpecQueue({ requestedIssueNumber: 39 }, [
      {
        number: 47,
        state: "OPEN",
        labels: failed.addLabels,
        body: "Position: 1\nDepends on: \n",
      },
      {
        number: 48,
        state: "OPEN",
        labels: [],
        body: "Position: 2\nDepends on: \n",
      },
    ]);

    expect(next).toMatchObject({ mode: "implement", ticket: 48, parked: 1 });
  });

  it.each([
    ["drained", { mode: "drained" as const, ticket: null }],
    ["no-spec", { mode: "no-spec" as const, ticket: null }],
    ["decompose", { mode: "decompose" as const, ticket: null }],
  ])("produces no handoff for a %s queue", (_mode, context) => {
    expect(decideHandoff(context, "shipped")).toEqual({
      action: "none",
      ticket: null,
      addLabels: [],
      removeLabels: [],
    });
  });

  it("ignores an ineligible mode even if it carries a ticket number", () => {
    expect(
      decideHandoff({ mode: "drained", ticket: 47 }, "shipped").action
    ).toBe("none");
  });

  it("produces no handoff when no build ran", () => {
    expect(decideHandoff(buildable, null).action).toBe("none");
    expect(
      decideHandoff({ mode: "implement", ticket: null }, "shipped").action
    ).toBe("none");
  });

  it("produces no handoff when only parked tickets remain", () => {
    const queue = decideSpecQueue({ requestedIssueNumber: 39 }, [
      {
        number: 61,
        state: "OPEN",
        labels: ["agent:blocked"],
        body: "Position: 1\nDepends on: \n",
      },
    ]);

    expect(queue).toMatchObject({ mode: "drained", parked: 1, stalled: true });
    expect(decideHandoff(queue, "shipped").action).toBe("none");
    expect(decideHandoff(queue, "failed").action).toBe("none");
  });

  it("produces no handoff when a dependency cycle stalls the queue", () => {
    const queue = decideSpecQueue({ requestedIssueNumber: 39 }, [
      {
        number: 71,
        state: "OPEN",
        labels: [],
        body: "Position: 1\nDepends on: 2\n",
      },
      {
        number: 72,
        state: "OPEN",
        labels: [],
        body: "Position: 2\nDepends on: 1\n",
      },
    ]);

    expect(queue).toMatchObject({ mode: "drained", stalled: true });
    expect(decideHandoff(queue, "shipped").action).toBe("none");
  });

  it("produces no handoff when the spec selection is absent", () => {
    const queue = decideSpecQueue({}, []);

    expect(queue).toMatchObject({ mode: "no-spec", spec: null });
    expect(decideHandoff(queue, "shipped").action).toBe("none");
    expect(decideHandoff(queue, "failed").action).toBe("none");
  });
});
