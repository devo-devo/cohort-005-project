import {
  claimKey,
  implementBranchName,
  jenkinsRunUrl,
  normalizeExploreTrigger,
  normalizeImplementSpecTrigger,
  normalizeImplementTrigger,
  normalizeReviewTrigger,
  reviewFallbackBranchName,
  statusCommentBody,
} from "../../app/modules/factory-control/index.server";
import {
  decideSpecQueue,
  parseQueueIssues,
} from "../../app/modules/spec-queue/index.server";
import { decideHandoff } from "../../app/modules/spec-queue/index.server";
import { decideReviewHandoff } from "../../app/modules/review-handoff/index.server";

type Command =
  | "explore-claim"
  | "implement-claim"
  | "implement-spec-claim"
  | "review-claim"
  | "implement-branch"
  | "review-fallback-branch"
  | "run-url"
  | "status-comment"
  | "spec-queue"
  | "spec-handoff"
  | "review-handoff";

function readJsonArg(index: number): unknown {
  const raw = process.argv[index];
  if (!raw) throw new Error(`missing JSON argument at position ${index}`);
  return JSON.parse(raw);
}

function out(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

const command = process.argv[2] as Command;

switch (command) {
  case "explore-claim":
    out({ claimKey: claimKey(normalizeExploreTrigger(readJsonArg(3))) });
    break;
  case "implement-claim":
    out({ claimKey: claimKey(normalizeImplementTrigger(readJsonArg(3))) });
    break;
  case "implement-spec-claim":
    out({ claimKey: claimKey(normalizeImplementSpecTrigger(readJsonArg(3))) });
    break;
  case "review-claim":
    out({ claimKey: claimKey(normalizeReviewTrigger(readJsonArg(3))) });
    break;
  case "implement-branch": {
    const input = readJsonArg(3) as { issueNumber: number; runId: string };
    out({ branch: implementBranchName(input.issueNumber, input.runId) });
    break;
  }
  case "review-fallback-branch": {
    const input = readJsonArg(3) as { prBranch: string; runId: string };
    out({ branch: reviewFallbackBranchName(input.prBranch, input.runId) });
    break;
  }
  case "run-url": {
    const input = readJsonArg(3) as { jenkinsBaseUrl: string; runId: string };
    out({
      url: jenkinsRunUrl({ jenkinsBaseUrl: input.jenkinsBaseUrl }, input.runId),
    });
    break;
  }
  case "status-comment":
    out({ body: statusCommentBody(readJsonArg(3) as never) });
    break;
  case "spec-queue": {
    const input = readJsonArg(3) as { selection: unknown; queue: unknown[] };
    const decision = decideSpecQueue(
      input.selection as never,
      parseQueueIssues(input.queue as never)
    );
    out(decision);
    break;
  }
  case "spec-handoff": {
    const input = readJsonArg(3) as {
      context: unknown;
      outcome: "shipped" | "failed" | null;
    };
    out(decideHandoff(input.context as never, input.outcome));
    break;
  }
  case "review-handoff":
    out(decideReviewHandoff(readJsonArg(3) as never));
    break;
  default:
    throw new Error(`unknown command: ${String(command)}`);
}
