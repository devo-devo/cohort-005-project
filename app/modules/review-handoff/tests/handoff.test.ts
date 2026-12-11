import { describe, expect, it } from "vitest";
import {
  decideReviewHandoff,
  fallbackBranchName,
  type ReviewRunInput,
} from "../index.server";

const RUN_URL = "https://jenkins.example.com/job/factory/9001/";

const baseInput: ReviewRunInput = {
  repo: "acme/cadence",
  prNumber: 42,
  baseRef: "main",
  headBranch: "agent/issue-7-123",
  runId: "9001",
  runUrl: RUN_URL,
  fixesCommitted: true,
  pushSucceeded: true,
  verdict: {
    result: "pass",
    body: "## Standards: PASS\n\nEverything is in order.",
  },
  prTitle: "Add review handoff",
  inlineFindings: [],
};

describe("review push handoff", () => {
  it("keeps successful fixes on the original PR branch", () => {
    const handoff = decideReviewHandoff(baseInput);

    expect(handoff.push).toMatchObject({
      mode: "pushed",
      branch: "agent/issue-7-123",
      fallbackPr: null,
      originalPrBlocked: false,
      originalPrConflict: false,
      forcePush: false,
    });
  });

  it("moves a rejected push to <head-branch>-<run id> and blocks the original PR", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
    });

    expect(handoff.push.mode).toBe("fallback");
    expect(handoff.push.branch).toBe("agent/issue-7-123-9001");
    expect(handoff.push.fallbackPr).toMatchObject({
      draft: true,
      repo: "acme/cadence",
      baseRef: "main",
      headBranch: "agent/issue-7-123-9001",
      originalPrNumber: 42,
    });
    expect(handoff.push.fallbackPr?.title).toBe(
      "Add review handoff (review run 9001)"
    );
    expect(handoff.push.originalPrBlocked).toBe(true);
    expect(handoff.push.originalPrConflict).toBe(true);
    expect(handoff.push.forcePush).toBe(false);
    expect(handoff.labels.finish.add).toContain("agent:blocked");
  });

  it("tells the caller how to rescue rejected fixes without a force push", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
    });
    const fallbackBody = handoff.push.fallbackPr?.body ?? "";
    const text = [handoff.comment.body, fallbackBody].join("\n");

    expect(text).toContain("agent/issue-7-123-9001");
    expect(text).toContain("Nothing was force-pushed");
    expect(text).toContain("The `agent:review` run on #42");
    expect(text).toContain("Keep this PR or #42");
    expect(text).toContain(`Built unattended by [this run](${RUN_URL}).`);
    expect(text).toContain("targeting `main` from `acme/cadence`");
    expect(text).not.toContain("--force");
    expect(text).not.toMatch(/you (must|should|need to) force/i);
  });

  it("names a fallback PR from the original title, or a default one", () => {
    const titled = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
      prTitle: "  Fix the thing  ",
      runId: " 9001 ",
    });
    const untitled = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
      prTitle: "   ",
    });

    expect(titled.push.fallbackPr?.title).toBe(
      "Fix the thing (review run 9001)"
    );
    expect(titled.push.fallbackPr?.headBranch).toBe("agent/issue-7-123-9001");
    expect(untitled.push.fallbackPr?.title).toBe(
      "Review fixes for PR #42 (review run 9001)"
    );
  });

  it.each([
    "",
    "../escape",
    "/leading",
    "trailing/",
    "release.lock",
    "has space",
    "double//slash",
    "bad~ref",
  ])("refuses to build a fallback branch from %j", (branch) => {
    expect(() => fallbackBranchName(branch, "9001")).toThrow(
      "PR branch is not a safe branch name"
    );
  });

  it.each([
    "",
    "../escape",
    "has space",
    "has/slash",
    "-leading",
    "9..9",
    "release.lock",
  ])("refuses to build a fallback branch with run id %j", (runId) => {
    expect(() => fallbackBranchName("agent/issue-7-123", runId)).toThrow(
      "run id must be a safe path token"
    );
  });

  it("does not invent a fallback when the review committed no fixes", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      fixesCommitted: false,
      pushSucceeded: false,
    });

    expect(handoff.push).toMatchObject({
      mode: "no-fixes",
      branch: "agent/issue-7-123",
      fallbackPr: null,
      originalPrBlocked: false,
      originalPrConflict: false,
      forcePush: false,
    });
    expect(handoff.labels.finish.add).not.toContain("agent:blocked");
  });
});

describe("review verdict handoff", () => {
  it("marks the original PR ready for human review on a passing verdict", () => {
    const handoff = decideReviewHandoff(baseInput);

    expect(handoff.verdict).toEqual({
      present: true,
      result: "pass",
      markOriginalPrReady: true,
      blocked: false,
      retryInstruction: null,
    });
    expect(handoff.status).toBe("ready-for-human-review");
    expect(handoff.comment.body).toContain("## Standards: PASS");
  });

  it("marks the original PR ready for human review on a failing verdict", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      verdict: {
        result: "fail",
        body: "## Standards: CHANGES REQUESTED\n\nOne finding remains.",
      },
    });

    expect(handoff.verdict).toMatchObject({
      present: true,
      result: "fail",
      markOriginalPrReady: true,
      blocked: false,
    });
    expect(handoff.status).toBe("ready-for-human-review");
    expect(handoff.comment.body).toContain("CHANGES REQUESTED");
  });

  it("blocks a run with no verdict and tells the caller how to retry", () => {
    const handoff = decideReviewHandoff({ ...baseInput, verdict: null });

    expect(handoff.verdict).toEqual({
      present: false,
      result: null,
      markOriginalPrReady: false,
      blocked: true,
      retryInstruction: "Re-add `agent:review` to retry.",
    });
    expect(handoff.status).toBe("blocked");
    expect(handoff.labels.finish.add).toContain("agent:blocked");
    expect(handoff.comment.body).toContain("produced no verdict");
    expect(handoff.comment.body).toContain("Re-add `agent:review` to retry.");
  });

  it("keeps a real verdict ready even when its fixes moved to the fallback", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
    });

    expect(handoff.verdict.markOriginalPrReady).toBe(true);
    expect(handoff.status).toBe("blocked");
    expect(handoff.labels.finish.add).toContain("agent:blocked");
  });

  it("uses a plain heading when the caller has no verdict body", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      verdict: { result: "fail" },
    });

    expect(handoff.comment.body).toBe(
      "## Verdict: FAIL\n\n---\n\nReviewed by the review workflow — [Jenkins run](https://jenkins.example.com/job/factory/9001/)."
    );
  });

  it("trims a verdict body before it becomes the comment", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      verdict: { result: "pass", body: "  \n## Standards: PASS\n\n  " },
    });

    expect(handoff.comment.body.startsWith("## Standards: PASS")).toBe(true);
    expect(handoff.comment.body.endsWith("\n\n  ")).toBe(false);
  });
});

describe("review comment handoff", () => {
  const finding = {
    path: "app/modules/review-handoff/lib/handoff.ts",
    line: 12,
    body: "Split this function before it grows.",
  };

  it("points inline findings at the original PR when the push succeeded", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      inlineFindings: [finding],
    });

    expect(handoff.comment.inlineTarget).toEqual({
      kind: "original-pr",
      prNumber: 42,
      branch: "agent/issue-7-123",
    });
    expect(handoff.comment.inlineFindings).toEqual([finding]);
    expect(handoff.comment.body).toContain(
      "app/modules/review-handoff/lib/handoff.ts:12"
    );
  });

  it("points inline findings at the fallback PR when the push was rejected", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      pushSucceeded: false,
      inlineFindings: [finding],
    });

    expect(handoff.comment.inlineTarget).toEqual({
      kind: "fallback-pr",
      prNumber: null,
      branch: "agent/issue-7-123-9001",
    });
  });

  it("includes the Jenkins run link supplied by the caller", () => {
    const handoff = decideReviewHandoff(baseInput);

    expect(handoff.comment.body).toContain(`[Jenkins run](${RUN_URL})`);
    expect(handoff.comment.body).toContain(
      "## Standards: PASS\n\nEverything is in order.\n\n---\n\nReviewed by the review workflow"
    );
  });

  it("omits the findings summary when the review left none", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      inlineFindings: [],
    });

    expect(handoff.comment.body).not.toContain("Inline findings left");
  });

  it("summarises every inline finding location", () => {
    const handoff = decideReviewHandoff({
      ...baseInput,
      inlineFindings: [
        finding,
        { path: "app/routes/example.tsx", line: 88, body: "Another." },
      ],
    });

    expect(handoff.comment.body).toContain(
      "Inline findings left: 2. `app/modules/review-handoff/lib/handoff.ts:12`, `app/routes/example.tsx:88`"
    );
  });

  it("treats an absent inline-findings list as empty", () => {
    const inputWithoutFindings = { ...baseInput };
    delete inputWithoutFindings.inlineFindings;
    const handoff = decideReviewHandoff(inputWithoutFindings);

    expect(handoff.comment.inlineFindings).toEqual([]);
  });
});
