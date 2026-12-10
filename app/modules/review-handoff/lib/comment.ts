import type { FallbackPullRequest } from "./fallback";
import type { InlineFinding, VerdictResult } from "./types";

export type ReviewCommentInput = {
  runUrl: string;
  verdictPresent: boolean;
  verdictBody?: string;
  verdictResult: VerdictResult | null;
  fallback: FallbackPullRequest | null;
  originalHeadBranch: string;
  findings: readonly InlineFinding[];
};

export function reviewCommentBody(input: ReviewCommentInput): string {
  const sections = [verdictSection(input)];
  if (input.fallback) {
    sections.push(fallbackNote(input.fallback, input.originalHeadBranch));
  }
  const findings = findingsSection(input.findings);
  if (findings) sections.push(findings);
  sections.push(
    `---\n\nReviewed by the review workflow — [Jenkins run](${input.runUrl}).`
  );
  return sections.join("\n\n");
}

function verdictSection(input: ReviewCommentInput): string {
  if (!input.verdictPresent) {
    return "The review run produced no verdict. See the logs. Re-add `agent:review` to retry.";
  }
  const body = input.verdictBody?.trim();
  if (body) return body;
  return `## Verdict: ${(input.verdictResult ?? "unknown").toUpperCase()}`;
}

function fallbackNote(
  fallback: FallbackPullRequest,
  originalHeadBranch: string
): string {
  return [
    `The push of this review's fixes to \`${originalHeadBranch}\` was **rejected**: the branch moved during this run. Nothing was force-pushed.`,
    `The fixes are on \`${fallback.headBranch}\`, opened as a draft PR against \`${fallback.baseRef}\`. The original PR is labelled \`agent:blocked\`: keep one of the two pull requests.`,
  ].join("\n");
}

function findingsSection(findings: readonly InlineFinding[]): string | null {
  if (findings.length === 0) return null;
  const locations = findings
    .map(({ path, line }) => `\`${path}:${line}\``)
    .join(", ");
  return `Inline findings left: ${findings.length}. ${locations}`;
}
