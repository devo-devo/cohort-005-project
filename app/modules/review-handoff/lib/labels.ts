export const AGENT_REVIEW_LABEL = "agent:review";
export const AGENT_IN_PROGRESS_LABEL = "agent:in-progress";
export const AGENT_BLOCKED_LABEL = "agent:blocked";

export type LabelTransition = {
  add: string[];
  remove: string[];
};

/**
 * The factory removes the trigger and any previous block before a review
 * starts. Putting `agent:review` back on is how a person retries.
 */
export function beginReviewLabels(): LabelTransition {
  return {
    add: [AGENT_IN_PROGRESS_LABEL],
    remove: [AGENT_REVIEW_LABEL, AGENT_BLOCKED_LABEL],
  };
}

/**
 * A review always gives up its in-progress claim. It blocks only when the
 * run has no verdict or its fixes had to move to a fallback PR.
 */
export function finishReviewLabels(blocked: boolean): LabelTransition {
  return {
    add: blocked ? [AGENT_BLOCKED_LABEL] : [],
    remove: [AGENT_IN_PROGRESS_LABEL],
  };
}
