import { z } from "zod";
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

function readJsonArg(index: number): unknown {
  const raw = process.argv[index];
  if (!raw) throw new Error(`missing JSON argument at position ${index}`);
  return JSON.parse(raw);
}

function out(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

const command = process.argv[2];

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
    const input = z
      .object({
        issueNumber: z.coerce.number().int().positive(),
        runId: z.string(),
      })
      .parse(readJsonArg(3));
    out({ branch: implementBranchName(input.issueNumber, input.runId) });
    break;
  }
  case "review-fallback-branch": {
    const input = z
      .object({ prBranch: z.string(), runId: z.string() })
      .parse(readJsonArg(3));
    out({ branch: reviewFallbackBranchName(input.prBranch, input.runId) });
    break;
  }
  case "run-url": {
    const input = z
      .object({
        jenkinsBaseUrl: z.string(),
        runId: z.string().optional(),
        jobName: z.string().optional(),
        buildNumber: z.union([z.string(), z.number()]).optional(),
      })
      .parse(readJsonArg(3));
    const run =
      input.jobName && input.buildNumber !== undefined
        ? { jobName: input.jobName, buildNumber: input.buildNumber }
        : input.runId;
    if (!run) throw new Error("runId or jobName+buildNumber is required");
    out({ url: jenkinsRunUrl({ jenkinsBaseUrl: input.jenkinsBaseUrl }, run) });
    break;
  }
  case "status-comment":
    out({ body: statusCommentBody(readJsonArg(3) as never) });
    break;
  case "spec-queue": {
    const input = z
      .object({ selection: z.unknown(), queue: z.array(z.unknown()) })
      .parse(readJsonArg(3));
    const decision = decideSpecQueue(
      input.selection as never,
      parseQueueIssues(input.queue as never)
    );
    out(decision);
    break;
  }
  case "spec-handoff": {
    const input = z
      .object({
        context: z.unknown(),
        outcome: z.enum(["shipped", "failed"]).nullable(),
      })
      .parse(readJsonArg(3));
    out(decideHandoff(input.context as never, input.outcome));
    break;
  }
  case "review-handoff":
    out(decideReviewHandoff(readJsonArg(3) as never));
    break;
  default:
    throw new Error(`unknown command: ${String(command)}`);
}
