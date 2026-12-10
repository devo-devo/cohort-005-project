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

export type HandoffDecision = {
  action: HandoffAction;
  ticket: number | null;
  /** Close the child so the next survey advances the frontier. */
  closeTicket: boolean;
  /** Leave the child open and label it `agent:blocked`. */
  parkTicket: boolean;
  /** Hand the shipped draft PR to the review flow. */
  requestReview: boolean;
  addLabels: string[];
  removeLabels: string[];
  /** Ask the chain for another survey after applying this handoff. */
  continueQueue: boolean;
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
    closeTicket: true,
    parkTicket: false,
    requestReview: true,
    addLabels: [],
    removeLabels: [AGENT_IN_PROGRESS_LABEL],
    continueQueue: true,
  };
}

function failedHandoff(ticket: number): HandoffDecision {
  return {
    action: "park",
    ticket,
    closeTicket: false,
    parkTicket: true,
    requestReview: false,
    addLabels: [AGENT_BLOCKED_LABEL],
    removeLabels: [AGENT_IN_PROGRESS_LABEL],
    continueQueue: true,
  };
}

function noHandoff(): HandoffDecision {
  return {
    action: "none",
    ticket: null,
    closeTicket: false,
    parkTicket: false,
    requestReview: false,
    addLabels: [],
    removeLabels: [],
    continueQueue: false,
  };
}
