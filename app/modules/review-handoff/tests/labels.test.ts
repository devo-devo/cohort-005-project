import { describe, expect, it } from "vitest";
import {
  AGENT_BLOCKED_LABEL,
  AGENT_IN_PROGRESS_LABEL,
  AGENT_REVIEW_LABEL,
  beginReviewLabels,
  decideReviewHandoff,
  finishReviewLabels,
  type ReviewRunInput,
} from "../index.server";

const baseInput: ReviewRunInput = {
  repo: "acme/cadence",
  prNumber: 42,
  baseRef: "main",
  headBranch: "agent/issue-7-123",
  runId: "9001",
  runUrl: "https://jenkins.example.com/job/factory/9001/",
  fixesCommitted: true,
  pushSucceeded: true,
  verdict: { result: "pass", body: "## Standards: PASS" },
};

describe("review label transitions", () => {
  it("names the factory labels", () => {
    expect([
      AGENT_REVIEW_LABEL,
      AGENT_IN_PROGRESS_LABEL,
      AGENT_BLOCKED_LABEL,
    ]).toEqual(["agent:review", "agent:in-progress", "agent:blocked"]);
  });

  it("removes the review trigger and old block, then claims in-progress", () => {
    expect(beginReviewLabels()).toEqual({
      add: ["agent:in-progress"],
      remove: ["agent:review", "agent:blocked"],
    });
  });

  it("adds blocked and removes in-progress when the run is blocked", () => {
    expect(finishReviewLabels(true)).toEqual({
      add: ["agent:blocked"],
      remove: ["agent:in-progress"],
    });
  });

  it("only removes in-progress when the run is not blocked", () => {
    expect(finishReviewLabels(false)).toEqual({
      add: [],
      remove: ["agent:in-progress"],
    });
  });

  it("keeps the start transition independent of the run outcome", () => {
    const successful = decideReviewHandoff(baseInput);
    const missingVerdict = decideReviewHandoff({
      ...baseInput,
      verdict: null,
    });

    expect(missingVerdict.labels.start).toEqual(successful.labels.start);
  });

  it("ends a successful review without the blocked label", () => {
    const handoff = decideReviewHandoff(baseInput);

    expect(handoff.labels.finish).toEqual({
      add: [],
      remove: [AGENT_IN_PROGRESS_LABEL],
    });
  });

  it("ends a missing-verdict review with the blocked label", () => {
    const handoff = decideReviewHandoff({ ...baseInput, verdict: null });

    expect(handoff.labels.finish).toEqual({
      add: [AGENT_BLOCKED_LABEL],
      remove: [AGENT_IN_PROGRESS_LABEL],
    });
  });

  it("ends a rejected-push review with the blocked label", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
    });

    expect(handoff.labels.finish).toEqual({
      add: [AGENT_BLOCKED_LABEL],
      remove: [AGENT_IN_PROGRESS_LABEL],
    });
  });
});
