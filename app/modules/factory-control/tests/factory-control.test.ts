import { describe, expect, it } from "vitest";
import {
  canActOnTrustedIssue,
  canReviewPullRequest,
  claimKey,
  implementBranchName,
  isTrustedAuthorAssociation,
  jenkinsRunUrl,
  normalizeExploreTrigger,
  normalizeImplementSpecTrigger,
  normalizeImplementTrigger,
  normalizeReviewTrigger,
  reviewFallbackBranchName,
  statusCommentBody,
} from "../index.server";

describe("factory-control trigger normalization", () => {
  it("normalizes the four task triggers", () => {
    expect(
      normalizeExploreTrigger({
        kind: "explore",
        label: "agent:explore",
        repo: "Acme/Repo",
      })
    ).toEqual({ kind: "explore", label: "agent:explore", repo: "Acme/Repo" });

    expect(
      normalizeImplementTrigger({
        kind: "implement",
        label: "agent:implement",
        repo: "Acme/Repo",
        issueNumber: "42",
      })
    ).toEqual({
      kind: "implement",
      label: "agent:implement",
      repo: "Acme/Repo",
      issueNumber: 42,
    });

    expect(
      normalizeImplementSpecTrigger({
        kind: "implement-spec",
        repo: "Acme/Repo",
        source: "manual",
        specIssueNumber: "7",
      })
    ).toEqual({
      kind: "implement-spec",
      repo: "Acme/Repo",
      source: "manual",
      specIssueNumber: 7,
    });

    expect(
      normalizeReviewTrigger({
        kind: "review",
        label: "agent:review",
        repo: "Acme/Repo",
        prNumber: 9,
        prAuthorAssociation: "MEMBER",
        prRepo: "Acme/Repo",
        headRef: "agent/issue-42-1",
        headSha: "abc1234",
      })
    ).toMatchObject({ kind: "review", prNumber: 9, headSha: "abc1234" });
  });

  it("rejects malformed or wrong-label trigger input", () => {
    expect(() =>
      normalizeImplementTrigger({
        kind: "implement",
        label: "agent:review",
        repo: "Acme/Repo",
        issueNumber: 1,
      })
    ).toThrow();

    expect(() =>
      normalizeImplementSpecTrigger({
        kind: "implement-spec",
        repo: "Acme/Repo",
        source: "schedule",
        label: "agent:implement-spec",
      })
    ).toThrow();

    expect(() =>
      normalizeImplementSpecTrigger({
        kind: "implement-spec",
        repo: "Acme/Repo",
        source: "label",
      })
    ).toThrow();

    expect(() =>
      normalizeReviewTrigger({
        kind: "review",
        label: "agent:review",
        repo: "Acme/Repo",
        prNumber: 0,
        prAuthorAssociation: "MEMBER",
        prRepo: "Acme/Repo",
        headRef: "main",
        headSha: "not-hex",
      })
    ).toThrow();
  });
});

describe("claim keys", () => {
  it("serializes the same ticket, PR, and spec queue repo-wide", () => {
    const implementA = normalizeImplementTrigger({
      kind: "implement",
      label: "agent:implement",
      repo: "Acme/Repo",
      issueNumber: 12,
    });
    const implementAAgain = normalizeImplementTrigger({
      kind: "implement",
      label: "agent:implement",
      repo: "acme/repo",
      issueNumber: 12,
    });
    const reviewA = normalizeReviewTrigger({
      kind: "review",
      label: "agent:review",
      repo: "Acme/Repo",
      prNumber: 5,
      prAuthorAssociation: "OWNER",
      prRepo: "Acme/Repo",
      headRef: "b",
      headSha: "abc1234",
    });
    const reviewAAgain = { ...reviewA };
    const specA = normalizeImplementSpecTrigger({
      kind: "implement-spec",
      repo: "Acme/Repo",
      source: "schedule",
    });
    const specManual = normalizeImplementSpecTrigger({
      kind: "implement-spec",
      repo: "Acme/Repo",
      source: "manual",
      specIssueNumber: 99,
    });

    expect(claimKey(implementA)).toBe(claimKey(implementAAgain));
    expect(claimKey(reviewA)).toBe(claimKey(reviewAAgain));
    expect(claimKey(specA)).toBe(claimKey(specManual));
    expect(claimKey(specA)).toBe("agent-implement-spec:acme/repo");
  });

  it("allows unrelated tickets, PRs, and repos to differ", () => {
    const implementA = claimKey(
      normalizeImplementTrigger({
        kind: "implement",
        label: "agent:implement",
        repo: "Acme/Repo",
        issueNumber: 12,
      })
    );
    const implementB = claimKey(
      normalizeImplementTrigger({
        kind: "implement",
        label: "agent:implement",
        repo: "Acme/Repo",
        issueNumber: 13,
      })
    );
    const reviewA = claimKey(
      normalizeReviewTrigger({
        kind: "review",
        label: "agent:review",
        repo: "Acme/Repo",
        prNumber: 5,
        prAuthorAssociation: "OWNER",
        prRepo: "Acme/Repo",
        headRef: "b",
        headSha: "abc1234",
      })
    );
    const reviewB = claimKey(
      normalizeReviewTrigger({
        kind: "review",
        label: "agent:review",
        repo: "Acme/Repo",
        prNumber: 6,
        prAuthorAssociation: "OWNER",
        prRepo: "Acme/Repo",
        headRef: "b",
        headSha: "abc1234",
      })
    );
    const otherRepo = claimKey(
      normalizeExploreTrigger({
        kind: "explore",
        label: "agent:explore",
        repo: "Acme/Other",
      })
    );

    expect(implementA).not.toBe(implementB);
    expect(reviewA).not.toBe(reviewB);
    expect(otherRepo).not.toBe("agent-explore:acme/repo");
  });
});

describe("branch names", () => {
  it("creates unique implement and review branch names per run id", () => {
    expect(implementBranchName(42, "48150640420")).toBe(
      "agent/issue-42-48150640420"
    );
    expect(implementBranchName(42, "48150640421")).toBe(
      "agent/issue-42-48150640421"
    );

    expect(reviewFallbackBranchName("agent/issue-42-1", "99")).toBe(
      "agent/issue-42-1-99"
    );
    expect(reviewFallbackBranchName("agent/issue-42-1", "100")).toBe(
      "agent/issue-42-1-100"
    );
  });

  it("rejects unsafe branch or run tokens", () => {
    expect(() => implementBranchName(1, "../oops")).toThrow();
    expect(() => implementBranchName(0, "1")).toThrow();
    expect(() => implementBranchName(1, "")).toThrow();
    expect(() => implementBranchName(1, "a/b")).toThrow();

    for (const bad of [
      "feature branch",
      "feature..x",
      "/leading",
      "trailing/",
      "bad.lock",
      "bad//slash",
      "bad~1",
      "bad^2",
      "bad:colon",
      "bad?mark",
      "bad*star",
      "bad[bracket",
      "bad\\slash",
    ]) {
      expect(() => reviewFallbackBranchName(bad, "1")).toThrow();
    }
    expect(() => reviewFallbackBranchName("ok", "../1")).toThrow();
  });
});

describe("status comments and run links", () => {
  it("includes the Jenkins run URL and retry instructions for blocked/failure", () => {
    const runUrl = jenkinsRunUrl(
      { jenkinsBaseUrl: "https://jenkins.example.com/" },
      "123"
    );
    const failed = statusCommentBody({
      status: "failed",
      kind: "implement",
      issueNumber: 7,
      runUrl,
      prUrl: "https://github.example.com/acme/repo/pull/88",
      branch: "agent/issue-7-123",
    });

    expect(runUrl).toBe("https://jenkins.example.com/job/factory/123/");
    expect(failed).toContain(runUrl);
    expect(failed).toContain("Implementer run **failed**");
    expect(failed).toContain(
      "Pull request: https://github.example.com/acme/repo/pull/88, from `agent/issue-7-123`."
    );
    expect(failed).toContain("Re-add `agent:implement` to retry.");
    expect(failed).toContain("<!-- factory:status -->");

    const blocked = statusCommentBody({
      status: "blocked",
      kind: "review",
      prNumber: 5,
      runUrl,
      detail: "The fixes are on a fallback branch.",
    });
    expect(blocked).toContain("Review run **blocked**");
    expect(blocked).toContain("The fixes are on a fallback branch.");
    expect(blocked).toContain("Re-add `agent:review` to retry.");
    expect(blocked).toContain(runUrl);

    expect(() =>
      jenkinsRunUrl({ jenkinsBaseUrl: "https://jenkins.example.com/" }, "../x")
    ).toThrow("run id must be a safe path token");
  });

  it("includes run links for building/success comments too", () => {
    const runUrl = "https://jenkins.example.com/job/factory/9/";
    expect(
      statusCommentBody({
        status: "building",
        kind: "implement",
        issueNumber: 3,
        runUrl,
      })
    ).toContain(
      "Building issue #3 — [Jenkins run](https://jenkins.example.com/job/factory/9/)."
    );
    expect(
      statusCommentBody({
        status: "succeeded",
        kind: "review",
        prNumber: 10,
        runUrl,
        prUrl: "https://github.example.com/acme/repo/pull/10",
      })
    ).toBe(
      "Review run **succeeded** — [Jenkins run](https://jenkins.example.com/job/factory/9/). Pull request: https://github.example.com/acme/repo/pull/10.\n\n<!-- factory:status -->"
    );

    expect(
      statusCommentBody({
        status: "building",
        kind: "explore",
        runUrl,
      })
    ).toContain("Exploring the labelled batch");
    expect(
      statusCommentBody({
        status: "building",
        kind: "implement-spec",
        runUrl,
      })
    ).toContain("Working the spec queue");
    expect(
      statusCommentBody({
        status: "failed",
        kind: "implement-spec",
        runUrl,
      })
    ).toContain("Take `agent:blocked` off to put it back in the queue.");
    expect(
      statusCommentBody({
        status: "failed",
        kind: "explore",
        runUrl,
      })
    ).toContain("Re-add `agent:explore` to retry.");
  });

  it("rejects missing ids and non-http run URLs", () => {
    expect(() =>
      statusCommentBody({
        status: "building",
        kind: "implement",
        runUrl: "https://jenkins.example.com/job/factory/1/",
      })
    ).toThrow("issueNumber is required");
    expect(() =>
      statusCommentBody({
        status: "building",
        kind: "review",
        runUrl: "https://jenkins.example.com/job/factory/1/",
      })
    ).toThrow("prNumber is required");
    expect(() =>
      statusCommentBody({
        status: "failed",
        kind: "review",
        prNumber: 1,
        runUrl: "ftp://jenkins.example.com/job/factory/1/",
      })
    ).toThrow("run URL must be http(s)");
    expect(() =>
      statusCommentBody({
        status: "failed",
        kind: "review",
        prNumber: 1,
        runUrl: "not a url",
      })
    ).toThrow("run URL must be a valid URL");
  });

  it("escapes backticks in branch names in status comments", () => {
    const body = statusCommentBody({
      status: "failed",
      kind: "implement",
      issueNumber: 1,
      runUrl: "https://jenkins.example.com/job/factory/1/",
      prUrl: "https://github.example.com/acme/repo/pull/1",
      branch: "agent/issue-1-`bad`",
    });
    expect(body).toContain("from `agent/issue-1-\\`bad\\``.");
  });
});

describe("trust and scope guards", () => {
  it("accepts trusted same-repo PR reviews and rejects foreign/untrusted ones", () => {
    expect(isTrustedAuthorAssociation("OWNER")).toBe(true);
    expect(isTrustedAuthorAssociation("MEMBER")).toBe(true);
    expect(isTrustedAuthorAssociation("COLLABORATOR")).toBe(true);
    expect(isTrustedAuthorAssociation("CONTRIBUTOR")).toBe(false);

    expect(
      canReviewPullRequest({
        repo: "Acme/Repo",
        prRepo: "acme/repo",
        prAuthorAssociation: "MEMBER",
      })
    ).toBe(true);

    expect(
      canReviewPullRequest({
        repo: "Acme/Repo",
        prRepo: "someone-else/repo",
        prAuthorAssociation: "MEMBER",
      })
    ).toBe(false);

    expect(
      canReviewPullRequest({
        repo: "Acme/Repo",
        prRepo: "Acme/Repo",
        prAuthorAssociation: "CONTRIBUTOR",
      })
    ).toBe(false);
  });

  it("guards ticket/spec actions to trusted collaborators", () => {
    expect(canActOnTrustedIssue({ authorAssociation: "COLLABORATOR" })).toBe(
      true
    );
    expect(canActOnTrustedIssue({ authorAssociation: "OWNER" })).toBe(true);
    expect(canActOnTrustedIssue({ authorAssociation: "CONTRIBUTOR" })).toBe(
      false
    );
    expect(canActOnTrustedIssue({ authorAssociation: "NONE" })).toBe(false);
  });
});
