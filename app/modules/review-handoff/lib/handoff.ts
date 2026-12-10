import { reviewCommentBody } from "./comment";
import { buildFallbackPullRequest, type FallbackPullRequest } from "./fallback";
import {
  beginReviewLabels,
  finishReviewLabels,
  type LabelTransition,
} from "./labels";
import type { InlineFinding, VerdictResult } from "./types";

export type ReviewVerdict = {
  result: VerdictResult;
  /** The verdict Markdown the reviewer wrote, when the caller has it. */
  body?: string;
};

export type ReviewRunInput = {
  repo: string;
  prNumber: number;
  baseRef: string;
  headBranch: string;
  runId: string;
  runUrl: string;
  fixesCommitted: boolean;
  pushSucceeded: boolean;
  verdict: ReviewVerdict | null;
  prTitle?: string;
  inlineFindings?: readonly InlineFinding[];
};

export type ReviewStatus = "ready-for-human-review" | "blocked";

export type PushOutcome = {
  mode: "pushed" | "fallback" | "no-fixes";
  /** The branch holding the review's fixes: the PR branch or the fallback. */
  branch: string;
  fallbackPr: FallbackPullRequest | null;
  originalPrBlocked: boolean;
  originalPrConflict: boolean;
  forcePush: false;
};

export type VerdictOutcome = {
  present: boolean;
  result: VerdictResult | null;
  markOriginalPrReady: boolean;
  blocked: boolean;
  retryInstruction: string | null;
};

export type InlineCommentTarget =
  | { kind: "original-pr"; prNumber: number; branch: string }
  | { kind: "fallback-pr"; prNumber: null; branch: string };

export type ReviewCommentPlan = {
  body: string;
  inlineFindings: readonly InlineFinding[];
  inlineTarget: InlineCommentTarget;
};

export type ReviewHandoff = {
  status: ReviewStatus;
  push: PushOutcome;
  verdict: VerdictOutcome;
  comment: ReviewCommentPlan;
  labels: {
    start: LabelTransition;
    finish: LabelTransition;
  };
};

const RETRY_INSTRUCTION = "Re-add `agent:review` to retry.";

export function decideReviewHandoff(input: ReviewRunInput): ReviewHandoff {
  const push = decidePush(input);
  const verdict = decideVerdict(input.verdict);
  const blocked = verdict.blocked || push.mode === "fallback";
  const findings = input.inlineFindings ?? [];

  return {
    status: blocked ? "blocked" : "ready-for-human-review",
    push,
    verdict,
    comment: {
      body: reviewCommentBody({
        runUrl: input.runUrl,
        verdictPresent: verdict.present,
        verdictBody: input.verdict?.body,
        verdictResult: verdict.result,
        fallback: push.fallbackPr,
        originalHeadBranch: input.headBranch,
        findings,
      }),
      inlineFindings: findings,
      inlineTarget: decideInlineTarget(input, push),
    },
    labels: {
      start: beginReviewLabels(),
      finish: finishReviewLabels(blocked),
    },
  };
}

function decidePush(input: ReviewRunInput): PushOutcome {
  if (!input.fixesCommitted) {
    return cleanPush("no-fixes", input.headBranch);
  }
  if (input.pushSucceeded) {
    return cleanPush("pushed", input.headBranch);
  }

  const fallbackPr = buildFallbackPullRequest({
    repo: input.repo,
    prNumber: input.prNumber,
    prTitle: input.prTitle,
    headBranch: input.headBranch,
    baseRef: input.baseRef,
    runId: input.runId,
    runUrl: input.runUrl,
  });
  return {
    mode: "fallback",
    branch: fallbackPr.headBranch,
    fallbackPr,
    originalPrBlocked: true,
    originalPrConflict: true,
    forcePush: false,
  };
}

function cleanPush(mode: "pushed" | "no-fixes", branch: string): PushOutcome {
  return {
    mode,
    branch,
    fallbackPr: null,
    originalPrBlocked: false,
    originalPrConflict: false,
    forcePush: false,
  };
}

function decideVerdict(verdict: ReviewVerdict | null): VerdictOutcome {
  if (!verdict) {
    return {
      present: false,
      result: null,
      markOriginalPrReady: false,
      blocked: true,
      retryInstruction: RETRY_INSTRUCTION,
    };
  }
  return {
    present: true,
    result: verdict.result,
    markOriginalPrReady: true,
    blocked: false,
    retryInstruction: null,
  };
}

function decideInlineTarget(
  input: ReviewRunInput,
  push: PushOutcome
): InlineCommentTarget {
  if (push.fallbackPr) {
    return {
      kind: "fallback-pr",
      prNumber: null,
      branch: push.fallbackPr.headBranch,
    };
  }
  return {
    kind: "original-pr",
    prNumber: input.prNumber,
    branch: input.headBranch,
  };
}
