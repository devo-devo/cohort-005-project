import { z } from "zod";

export type FactoryControlConfig = {
  /** Jenkins base URL, e.g. https://jenkins.example.com */
  jenkinsBaseUrl: string;
  /** GitHub Enterprise host, e.g. github.example.com */
  githubHost: string;
  /** Repository in owner/name form. */
  githubRepo: string;
  /** Jenkins agent label used by the factory jobs. */
  runnerLabel: string;
};

export type AuthorAssociation =
  | "OWNER"
  | "MEMBER"
  | "COLLABORATOR"
  | "CONTRIBUTOR"
  | "FIRST_TIME_CONTRIBUTOR"
  | "FIRST_TIMER"
  | "MANNEQUIN"
  | "NONE";

const trustedAssociations = new Set<AuthorAssociation>([
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
]);

const positiveInt = z.coerce.number().int().positive();

const exploreTriggerSchema = z.object({
  kind: z.literal("explore"),
  label: z.literal("agent:explore"),
  repo: z.string().min(1),
});

const implementTriggerSchema = z.object({
  kind: z.literal("implement"),
  label: z.literal("agent:implement"),
  repo: z.string().min(1),
  issueNumber: positiveInt,
});

const implementSpecTriggerSchema = z
  .object({
    kind: z.literal("implement-spec"),
    repo: z.string().min(1),
    source: z.enum(["label", "schedule", "manual"]),
    label: z.literal("agent:implement-spec").optional(),
    specIssueNumber: positiveInt.optional(),
  })
  .superRefine((value, refinementContext) => {
    if (value.source === "label" && value.label !== "agent:implement-spec") {
      refinementContext.addIssue({
        code: z.ZodIssueCode.custom,
        message: "label trigger requires the agent:implement-spec label",
        path: ["label"],
      });
    }
    if (value.source !== "label" && value.label !== undefined) {
      refinementContext.addIssue({
        code: z.ZodIssueCode.custom,
        message: "label is only valid for label triggers",
        path: ["label"],
      });
    }
  });

const reviewTriggerSchema = z.object({
  kind: z.literal("review"),
  label: z.literal("agent:review"),
  repo: z.string().min(1),
  prNumber: positiveInt,
  prAuthorAssociation: z.string().min(1),
  prRepo: z.string().min(1),
  headRef: z.string().min(1),
  headSha: z.string().regex(/^[0-9a-f]{7,40}$/i, "head SHA must be hex"),
});

export type ExploreTrigger = z.infer<typeof exploreTriggerSchema>;
export type ImplementTrigger = z.infer<typeof implementTriggerSchema>;
export type ImplementSpecTrigger = z.infer<typeof implementSpecTriggerSchema>;
export type ReviewTrigger = z.infer<typeof reviewTriggerSchema>;
export type FactoryTrigger =
  | ExploreTrigger
  | ImplementTrigger
  | ImplementSpecTrigger
  | ReviewTrigger;

export function normalizeExploreTrigger(input: unknown): ExploreTrigger {
  return exploreTriggerSchema.parse(input);
}

export function normalizeImplementTrigger(input: unknown): ImplementTrigger {
  return implementTriggerSchema.parse(input);
}

export function normalizeImplementSpecTrigger(
  input: unknown
): ImplementSpecTrigger {
  return implementSpecTriggerSchema.parse(input);
}

export function normalizeReviewTrigger(input: unknown): ReviewTrigger {
  return reviewTriggerSchema.parse(input);
}

export function isTrustedAuthorAssociation(
  association: string
): association is "OWNER" | "MEMBER" | "COLLABORATOR" {
  return trustedAssociations.has(association as AuthorAssociation);
}

/** Same-repository PRs only; forks are never eligible for review. */
export function canReviewPullRequest(trigger: {
  repo: string;
  prRepo: string;
  prAuthorAssociation: string;
}): boolean {
  return (
    sameRepository(trigger.repo, trigger.prRepo) &&
    isTrustedAuthorAssociation(trigger.prAuthorAssociation)
  );
}

function sameRepository(repoA: string, repoB: string): boolean {
  return normalizeRepo(repoA) === normalizeRepo(repoB);
}

function normalizeRepo(repo: string): string {
  return repo.trim().toLowerCase();
}

export function claimKey(trigger: FactoryTrigger): string {
  switch (trigger.kind) {
    case "explore":
      return `agent-explore:${normalizeRepo(trigger.repo)}`;
    case "implement":
      return `agent-implement:${normalizeRepo(trigger.repo)}#${trigger.issueNumber}`;
    case "implement-spec":
      return `agent-implement-spec:${normalizeRepo(trigger.repo)}`;
    case "review":
      return `agent-review:${normalizeRepo(trigger.repo)}#${trigger.prNumber}`;
  }
}

export function implementBranchName(
  issueNumber: number,
  runId: string
): string {
  const issue = positiveInt.parse(issueNumber);
  const run = runIdToken(runId);
  return `agent/issue-${issue}-${run}`;
}

export function reviewFallbackBranchName(
  prBranch: string,
  runId: string
): string {
  const branch = safeBranchSegment(prBranch);
  const run = runIdToken(runId);
  return `${branch}-${run}`;
}

function runIdToken(runId: string): string {
  const trimmed = runId.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)) {
    throw new Error("run id must be a safe path token");
  }
  return trimmed;
}

function safeBranchSegment(branch: string): string {
  const trimmed = branch.trim();
  if (
    !trimmed ||
    trimmed.includes("..") ||
    trimmed.startsWith("/") ||
    trimmed.endsWith("/") ||
    trimmed.endsWith(".lock") ||
    /[\s~^:?*[\\]/.test(trimmed) ||
    /\/\//.test(trimmed)
  ) {
    throw new Error("PR branch is not a safe branch name");
  }
  return trimmed;
}

export function jenkinsRunUrl(
  config: Pick<FactoryControlConfig, "jenkinsBaseUrl">,
  run: { jobName: string; buildNumber: string | number } | string
): string {
  const base = config.jenkinsBaseUrl.replace(/\/+$/, "");
  if (typeof run === "string") {
    const build = encodeURIComponent(runIdToken(run));
    return `${base}/${build}/`;
  }
  const job = runIdToken(run.jobName);
  const build = String(run.buildNumber).trim();
  if (!/^[0-9]+$/.test(build)) {
    throw new Error("build number must be a positive integer");
  }
  return `${base}/job/${encodeURIComponent(job)}/${encodeURIComponent(build)}/`;
}

type Status = "building" | "blocked" | "failed" | "succeeded";

export type StatusCommentInput = {
  status: Status;
  runUrl: string;
  kind: "implement" | "review" | "explore" | "implement-spec";
  issueNumber?: number;
  prNumber?: number;
  branch?: string;
  prUrl?: string;
  detail?: string;
};

export function statusCommentBody(input: StatusCommentInput): string {
  const runUrl = requireHttpUrl(input.runUrl);
  const lines: string[] = [];

  if (input.status === "building") {
    const target =
      input.kind === "review"
        ? `Reviewing PR #${requireNumber("prNumber", input.prNumber)}`
        : input.kind === "implement"
          ? `Building issue #${requireNumber("issueNumber", input.issueNumber)}`
          : input.kind === "explore"
            ? "Exploring the labelled batch"
            : "Working the spec queue";
    lines.push(`${target} — [Jenkins run](${runUrl}).`);
  } else if (input.status === "succeeded") {
    const where = input.prUrl ? ` Pull request: ${input.prUrl}.` : "";
    lines.push(
      `${labelForKind(input.kind)} run **succeeded** — [Jenkins run](${runUrl}).${where}`
    );
  } else {
    const where =
      input.prUrl && input.branch
        ? ` Pull request: ${input.prUrl}, from \`${escapeInlineCode(input.branch)}\`.`
        : input.prUrl
          ? ` Pull request: ${input.prUrl}.`
          : "";
    const detail = input.detail ? ` ${input.detail.trim()}` : "";
    lines.push(
      `${labelForKind(input.kind)} run **${input.status}** — [Jenkins run](${runUrl}).${where}${detail}`
    );
    lines.push("");
    lines.push(retryInstruction(input.kind));
  }

  lines.push("");
  lines.push("<!-- factory:status -->");
  return lines.join("\n");
}

function labelForKind(kind: StatusCommentInput["kind"]): string {
  switch (kind) {
    case "implement":
      return "Implementer";
    case "review":
      return "Review";
    case "explore":
      return "Explore";
    case "implement-spec":
      return "Spec implementer";
  }
}

function retryInstruction(kind: StatusCommentInput["kind"]): string {
  switch (kind) {
    case "implement":
      return "Re-add `agent:implement` to retry.";
    case "review":
      return "Re-add `agent:review` to retry.";
    case "explore":
      return "Re-add `agent:explore` to retry.";
    case "implement-spec":
      return "Re-add `agent:implement-spec` or use the Jenkins manual trigger to retry.";
  }
}

function requireNumber(name: string, value: number | undefined): number {
  if (value === undefined || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function requireHttpUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("run URL must be a valid URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("run URL must be http(s)");
  }
  return url.toString();
}

function escapeInlineCode(value: string): string {
  return value.replaceAll("`", "\\`");
}
