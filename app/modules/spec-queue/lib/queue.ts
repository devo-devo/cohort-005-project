import { z } from "zod";

export type QueueState = "open" | "closed";

export type LabelledRecord = string | { name: string };

/**
 * A queue issue as it comes back from the tracker. `position` and
 * `dependsOn` may be supplied directly, or read from the machine lines the
 * decomposer writes into the ticket body.
 */
export type QueueIssueInput = {
  number: number;
  state: string;
  labels: readonly LabelledRecord[];
  body?: string;
  position?: number;
  dependsOn?: readonly number[];
  depends_on?: readonly number[];
};

export type QueueIssue = {
  number: number;
  state: QueueState;
  labels: string[];
  position: number;
  dependsOn: number[];
};

/**
 * The trigger's spec choice. `requestedIssueNumber` is a labelled issue or a
 * manual spec number; `labelledIssueNumber` is the open issue carrying the
 * `agent:implement-spec` label when the trigger named none.
 */
export type SpecSelection = {
  requestedIssueNumber?: number | string | null;
  labelledIssueNumber?: number | string | null;
};

export type QueueMode = "decompose" | "implement" | "drained" | "no-spec";

export type QueueDecision = {
  mode: QueueMode;
  spec: number | null;
  /** Lowest-position eligible ticket, or null when nothing can be built. */
  ticket: number | null;
  /** Open tickets that are not parked with `agent:blocked`. */
  open: number;
  /** Open, non-parked tickets whose dependencies are all closed. */
  unblocked: number;
  /** Open tickets parked with `agent:blocked`. */
  parked: number;
  /** The queue's open, non-parked count: the survey's `remaining` output. */
  remaining: number;
  /** Open work exists, but none of it can be dispatched. */
  stalled: boolean;
};

export const AGENT_BLOCKED_LABEL = "agent:blocked";

const DEFAULT_POSITION = 999;

export function parseQueueIssue(input: QueueIssueInput): QueueIssue {
  return {
    number: input.number,
    state: normalizeState(input.state),
    labels: normalizeLabels(input.labels),
    position: normalizePosition(input.position ?? positionFromBody(input.body)),
    dependsOn: normalizeDepends(
      input.dependsOn ?? input.depends_on ?? dependsFromBody(input.body)
    ),
  };
}

export function parseQueueIssues(
  inputs: readonly QueueIssueInput[]
): QueueIssue[] {
  return inputs.map(parseQueueIssue);
}

export function decideSpecQueue(
  selection: SpecSelection,
  queue: readonly QueueIssueInput[]
): QueueDecision {
  const spec = selectSpecNumber(selection);
  if (spec === null) return emptyDecision("no-spec", null);

  const issues = parseQueueIssues(queue);
  if (issues.length === 0) return emptyDecision("decompose", spec);

  const closedPositions = new Set(
    issues
      .filter((issue) => issue.state === "closed")
      .map((issue) => issue.position)
  );
  const frontier = frontierTickets(issues, closedPositions);
  const counts = countIssues(issues);
  const ticket = frontier[0]?.number ?? null;

  return {
    mode: ticket === null ? "drained" : "implement",
    spec,
    ticket,
    open: counts.open,
    unblocked: frontier.length,
    parked: counts.parked,
    remaining: counts.open,
    stalled: ticket === null && counts.totalOpen > 0,
  };
}

function emptyDecision(mode: QueueMode, spec: number | null): QueueDecision {
  return {
    mode,
    spec,
    ticket: null,
    open: 0,
    unblocked: 0,
    parked: 0,
    remaining: 0,
    stalled: false,
  };
}

function selectSpecNumber(selection: SpecSelection): number | null {
  return (
    toPositiveInt(selection.requestedIssueNumber) ??
    toPositiveInt(selection.labelledIssueNumber)
  );
}

const positiveIntValue = z
  .union([z.number(), z.string()])
  .pipe(z.coerce.number().int().positive());

function toPositiveInt(value: unknown): number | null {
  if (typeof value === "boolean") return null;
  const parsed = positiveIntValue.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function frontierTickets(
  issues: readonly QueueIssue[],
  closedPositions: ReadonlySet<number>
): QueueIssue[] {
  return issues
    .filter(
      (issue) =>
        issue.state === "open" && !issue.labels.includes(AGENT_BLOCKED_LABEL)
    )
    .filter((issue) =>
      issue.dependsOn.every((position) => closedPositions.has(position))
    )
    .sort(
      (left, right) =>
        left.position - right.position || left.number - right.number
    );
}

function countIssues(issues: readonly QueueIssue[]) {
  let open = 0;
  let parked = 0;
  let totalOpen = 0;

  for (const issue of issues) {
    if (issue.state !== "open") continue;
    totalOpen += 1;
    if (issue.labels.includes(AGENT_BLOCKED_LABEL)) parked += 1;
    else open += 1;
  }

  return { open, parked, totalOpen };
}

function normalizeState(state: string): QueueState {
  return state.trim().toLowerCase() === "closed" ? "closed" : "open";
}

function normalizeLabels(labels: readonly LabelledRecord[]): string[] {
  return labels
    .map((label) => (typeof label === "string" ? label : label.name))
    .map((label) => label.trim())
    .filter(Boolean);
}

function normalizePosition(position: number): number {
  return Number.isInteger(position) && position > 0
    ? position
    : DEFAULT_POSITION;
}

function normalizeDepends(dependsOn: readonly number[]): number[] {
  return [...new Set(dependsOn)]
    .filter((position) => Number.isInteger(position) && position > 0)
    .sort((left, right) => left - right);
}

function positionFromBody(body: string | undefined): number {
  const match = body?.match(/^\s*Position:\s*([0-9]+)\s*$/im);
  if (!match) return DEFAULT_POSITION;
  const parsed = positiveIntValue.safeParse(match[1]);
  return parsed.success ? parsed.data : DEFAULT_POSITION;
}

function dependsFromBody(body: string | undefined): number[] {
  const match = body?.match(/^\s*Depends on:\s*(.*)$/im);
  if (!match) return [];

  return match[1]
    .split(/[,\s]+/)
    .map((token) => positiveIntValue.safeParse(token.replace(/^#/, "")))
    .flatMap((result) => (result.success ? [result.data] : []));
}
