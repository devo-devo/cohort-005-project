import {
  AGENT_BLOCKED_LABEL,
  type QueueDecision,
  type QueueMode,
} from "./queue";

export type BuildOutcome = "shipped" | "failed";

export type HandoffContext = {
  mode: QueueMode;
  ticket: number | null;
};

export type HandoffAction = "hand-to-review" | "park" | "none";

/**
 * The whole decision is the action: `hand-to-review` closes the child and
 * sends its PR to review, `park` leaves it open and labels it `agent:blocked`,
 * and `none` stops the chain. Callers switch on it rather than reading flags
 * that could disagree with it.
 */
export type HandoffDecision = {
  action: HandoffAction;
  ticket: number | null;
  addLabels: string[];
  removeLabels: string[];
};

const AGENT_IN_PROGRESS_LABEL = "agent:in-progress";

/**
 * What to do after a build. A shipped child closes and goes to review; a
 * failed child is parked so the next survey can pick an independent ticket.
 * A queue with no buildable ticket has nothing to hand off.
 */
export function decideHandoff(
  context: HandoffContext | QueueDecision,
  outcome: BuildOutcome | null | undefined
): HandoffDecision {
  if (context.mode !== "implement" || context.ticket === null || !outcome) {
    return noHandoff();
  }

  return outcome === "shipped"
    ? shippedHandoff(context.ticket)
    : failedHandoff(context.ticket);
}

function shippedHandoff(ticket: number): HandoffDecision {
  return {
    action: "hand-to-review",
    ticket,
    addLabels: [],
    removeLabels: [AGENT_IN_PROGRESS_LABEL],
  };
}

function failedHandoff(ticket: number): HandoffDecision {
  return {
    action: "park",
    ticket,
    addLabels: [AGENT_BLOCKED_LABEL],
    removeLabels: [AGENT_IN_PROGRESS_LABEL],
  };
}

function noHandoff(): HandoffDecision {
  return {
    action: "none",
    ticket: null,
    addLabels: [],
    removeLabels: [],
  };
}
