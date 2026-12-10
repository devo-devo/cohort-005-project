import { describe, expect, it } from "vitest";
import { decideSpecQueue, parseQueueIssue } from "../index.server";

type Label = string | { name: string };

function body(position: number, dependsOn: number[] = []): string {
  return [
    "Part of #39",
    "",
    `Position: ${position}`,
    `Depends on: ${dependsOn.join(", ")}`,
    "Shape: service-module",
    "",
    "---",
    "",
    "## What",
    "",
  ].join("\n");
}

function ticket(
  number: number,
  position: number,
  options: {
    state?: "OPEN" | "CLOSED";
    dependsOn?: number[];
    labels?: Label[];
  } = {}
) {
  return {
    number,
    state: options.state ?? "OPEN",
    labels: options.labels ?? [],
    body: body(position, options.dependsOn),
  };
}

const spec = { requestedIssueNumber: 39 };

describe("parseQueueIssue", () => {
  it("reads position and dependencies from the ticket body", () => {
    const parsed = parseQueueIssue({
      number: 47,
      state: "open",
      labels: ["spec:39", { name: "agent:blocked" }],
      body: "Position: 2\nDepends on: #1, 3\n",
    });

    expect(parsed).toEqual({
      number: 47,
      state: "open",
      labels: ["spec:39", "agent:blocked"],
      position: 2,
      dependsOn: [1, 3],
    });
  });

  it("prefers explicit position and dependencies over the body", () => {
    const parsed = parseQueueIssue({
      number: 48,
      state: " CLOSED ",
      labels: [],
      body: "Position: 9\nDepends on: 9\n",
      position: 4,
      dependsOn: [2],
    });

    expect(parsed.position).toBe(4);
    expect(parsed.dependsOn).toEqual([2]);
    expect(parsed.state).toBe("closed");
  });

  it("defaults a missing position and empty dependencies", () => {
    expect(
      parseQueueIssue({
        number: 49,
        state: "OPEN",
        labels: [],
      })
    ).toMatchObject({ position: 999, dependsOn: [] });
  });

  it("reads a multi-digit position only from its own machine line", () => {
    expect(
      parseQueueIssue({
        number: 50,
        state: "OPEN",
        labels: [],
        body: "Position: 12 trailing\nDepends on: \n",
      }).position
    ).toBe(999);

    expect(
      parseQueueIssue({
        number: 51,
        state: "OPEN",
        labels: [],
        body: "Prefix Position: 5\nPosition: 12\n",
      }).position
    ).toBe(12);
  });

  it("rejects invalid positions and cleans dependency lists", () => {
    const parsed = parseQueueIssue({
      number: 52,
      state: "OPEN",
      labels: [" spec:39 ", " agent:blocked ", ""],
      position: -1,
      dependsOn: [3, 0, 1, 3, -2, 1.5, 2],
    });

    expect(parsed.position).toBe(999);
    expect(parsed.dependsOn).toEqual([1, 2, 3]);
    expect(parsed.labels).toEqual(["spec:39", "agent:blocked"]);

    expect(
      parseQueueIssue({
        number: 53,
        state: "OPEN",
        labels: [],
        body: "",
        position: 0,
      }).position
    ).toBe(999);
  });

  it("reads compact and malformed machine lines defensively", () => {
    expect(
      parseQueueIssue({
        number: 54,
        state: "OPEN",
        labels: [],
        body: "Position:12\nDepends on:1,,,2, 0, -2, 1.5, #3\n",
      })
    ).toMatchObject({ position: 12, dependsOn: [1, 2, 3] });

    expect(
      parseQueueIssue({
        number: 55,
        state: "OPEN",
        labels: [],
        body: "XPosition: 5\nXDepends on: 9\n",
      })
    ).toMatchObject({ position: 999, dependsOn: [] });

    expect(
      parseQueueIssue({
        number: 56,
        state: "OPEN",
        labels: [],
        body: "Position: 12trailing\nDepends on: 1#2\n",
      })
    ).toMatchObject({ position: 999, dependsOn: [] });
  });
});

describe("decideSpecQueue spec selection", () => {
  it("returns no-spec when the trigger names no spec and none is labelled", () => {
    expect(decideSpecQueue({}, [ticket(1, 1)])).toMatchObject({
      mode: "no-spec",
      spec: null,
      ticket: null,
      open: 0,
      parked: 0,
      remaining: 0,
      stalled: false,
    });
  });

  it("returns no-spec when a manual trigger is missing its spec number", () => {
    expect(
      decideSpecQueue({ requestedIssueNumber: null }, [ticket(1, 1)]).mode
    ).toBe("no-spec");
  });

  it("falls back to the issue labelled agent:implement-spec", () => {
    expect(decideSpecQueue({ labelledIssueNumber: "7" }, []).spec).toBe(7);
  });

  it("prefers the trigger's requested spec over the labelled one", () => {
    expect(
      decideSpecQueue({ requestedIssueNumber: 39, labelledIssueNumber: 7 }, [])
        .spec
    ).toBe(39);
  });

  it.each([0, -1, 1.5, "not-a-number", true])(
    "treats an invalid spec selection %s as missing",
    (requestedIssueNumber) => {
      expect(
        decideSpecQueue(
          { requestedIssueNumber: requestedIssueNumber as number },
          []
        ).mode
      ).toBe("no-spec");
    }
  );
});

describe("decideSpecQueue modes", () => {
  it("decomposes when the spec has no queue at all", () => {
    expect(decideSpecQueue(spec, [])).toMatchObject({
      mode: "decompose",
      spec: 39,
      ticket: null,
      open: 0,
      parked: 0,
      stalled: false,
    });
  });

  it("drains when every queued ticket is closed", () => {
    expect(
      decideSpecQueue(spec, [
        ticket(1, 1, { state: "CLOSED" }),
        ticket(2, 2, { state: "CLOSED", dependsOn: [1] }),
      ])
    ).toMatchObject({
      mode: "drained",
      ticket: null,
      open: 0,
      unblocked: 0,
      parked: 0,
      remaining: 0,
      stalled: false,
    });
  });

  it("implements the lowest open position whose dependencies are closed", () => {
    const decision = decideSpecQueue(spec, [
      ticket(11, 1, { state: "CLOSED" }),
      ticket(12, 2, { dependsOn: [1] }),
      ticket(13, 3),
    ]);

    expect(decision).toMatchObject({
      mode: "implement",
      ticket: 12,
      open: 2,
      unblocked: 2,
      parked: 0,
      remaining: 2,
      stalled: false,
    });
  });

  it("skips a lower position that still depends on an open ticket", () => {
    const decision = decideSpecQueue(spec, [
      ticket(21, 1, { dependsOn: [2] }),
      ticket(22, 2),
    ]);

    expect(decision.ticket).toBe(22);
  });

  it("breaks equal positions by issue number", () => {
    expect(decideSpecQueue(spec, [ticket(101, 1), ticket(99, 1)]).ticket).toBe(
      99
    );
  });

  it("ignores closed tickets when choosing the lowest open position", () => {
    expect(
      decideSpecQueue(spec, [ticket(31, 1, { state: "CLOSED" }), ticket(32, 2)])
        .ticket
    ).toBe(32);
  });
});

describe("decideSpecQueue parked tickets", () => {
  it("excludes agent:blocked tickets from the frontier and counts them as parked", () => {
    const decision = decideSpecQueue(spec, [
      ticket(41, 1, { labels: ["agent:blocked"] }),
      ticket(42, 2),
    ]);

    expect(decision).toMatchObject({
      mode: "implement",
      ticket: 42,
      open: 1,
      unblocked: 1,
      parked: 1,
      remaining: 1,
      stalled: false,
    });
  });

  it("keeps dependents of a parked ticket out of the frontier", () => {
    const decision = decideSpecQueue(spec, [
      ticket(51, 1, { labels: [{ name: "agent:blocked" }] }),
      ticket(52, 2, { dependsOn: [1] }),
      ticket(53, 3),
    ]);

    expect(decision.ticket).toBe(53);
    expect(decision.unblocked).toBe(1);
    expect(decision.parked).toBe(1);
  });

  it("drains and reports a stall when only parked tickets remain", () => {
    expect(
      decideSpecQueue(spec, [
        ticket(61, 1, { labels: ["agent:blocked"] }),
        ticket(62, 2, { labels: ["agent:blocked"] }),
      ])
    ).toMatchObject({
      mode: "drained",
      ticket: null,
      open: 0,
      unblocked: 0,
      parked: 2,
      remaining: 0,
      stalled: true,
    });
  });

  it("drains and reports a stall when open tickets form a dependency cycle", () => {
    expect(
      decideSpecQueue(spec, [
        ticket(71, 1, { dependsOn: [2] }),
        ticket(72, 2, { dependsOn: [1] }),
      ])
    ).toMatchObject({
      mode: "drained",
      ticket: null,
      open: 2,
      unblocked: 0,
      parked: 0,
      remaining: 2,
      stalled: true,
    });
  });
});
