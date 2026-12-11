export type FallbackPullRequest = {
  draft: true;
  repo: string;
  baseRef: string;
  headBranch: string;
  title: string;
  body: string;
  originalPrNumber: number;
};

export type FallbackInput = {
  repo: string;
  prNumber: number;
  prTitle?: string;
  headBranch: string;
  baseRef: string;
  runId: string;
  runUrl: string;
};

export function fallbackBranchName(headBranch: string, runId: string): string {
  return `${safeBranch(headBranch)}-${safeRunId(runId)}`;
}

export function buildFallbackPullRequest(
  input: FallbackInput
): FallbackPullRequest {
  const headBranch = fallbackBranchName(input.headBranch, input.runId);
  return {
    draft: true,
    repo: input.repo,
    baseRef: input.baseRef,
    headBranch,
    title: fallbackTitle(input),
    body: fallbackBody(input, headBranch),
    originalPrNumber: input.prNumber,
  };
}

function fallbackTitle(input: FallbackInput): string {
  const title =
    input.prTitle?.trim() || `Review fixes for PR #${input.prNumber}`;
  return `${title} (review run ${input.runId.trim()})`;
}

function fallbackBody(input: FallbackInput, headBranch: string): string {
  return [
    `The \`agent:review\` run on #${input.prNumber} committed fixes on top of \`${input.headBranch}\`,`,
    `but \`${input.headBranch}\` moved during the run and the push was rejected. These are those fixes,`,
    `so they are not lost. Keep this PR or #${input.prNumber}, and close the other.`,
    "",
    `Built unattended by [this run](${input.runUrl}).`,
    "",
    `The fixes are on \`${headBranch}\`, targeting \`${input.baseRef}\` from \`${input.repo}\`.`,
  ].join("\n");
}

function safeBranch(branch: string): string {
  const trimmed = branch.trim();
  if (
    !trimmed ||
    trimmed.includes("..") ||
    trimmed.startsWith("/") ||
    trimmed.endsWith("/") ||
    trimmed.endsWith(".lock") ||
    /[\s~^:?*[\\]/.test(trimmed) ||
    trimmed.includes("//")
  ) {
    throw new Error("PR branch is not a safe branch name");
  }
  return trimmed;
}

function safeRunId(runId: string): string {
  const trimmed = runId.trim();
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed) ||
    trimmed.includes("..") ||
    trimmed.endsWith(".lock")
  ) {
    throw new Error("run id must be a safe path token");
  }
  return trimmed;
}
