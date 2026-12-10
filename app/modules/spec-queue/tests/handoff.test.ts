import { describe, expect, it } from "vitest";
import { decideHandoff, decideSpecQueue } from "../index.server";

const buildable = { mode: "implement" as const, ticket: 47 };

describe("decideHandoff", () => {
  it("closes a shipped child and hands its PR to review", () => {
    expect(decideHandoff(buildable, "shipped")).toEqual({
      action: "hand-to-review",
      ticket: 47,
      closeTicket: true,
      parkTicket: false,
      requestReview: true,
      addLabels: [],
      removeLabels: ["agent:in-progress"],
      continueQueue: true,
    });
  });

  it("parks a failed child and asks the chain to survey again", () => {
    expect(decideHandoff(buildable, "failed")).toEqual({
      action: "park",
      ticket: 47,
      closeTicket: false,
      parkTicket: true,
      requestReview: false,
      addLabels: ["agent:blocked"],
      removeLabels: ["agent:in-progress"],
      continueQueue: true,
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
      closeTicket: false,
      parkTicket: false,
      requestReview: false,
      addLabels: [],
      removeLabels: [],
      continueQueue: false,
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
});
