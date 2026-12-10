# Jenkins factory pipelines

These Jenkinsfiles are the live orchestrator definitions for the four factory tasks. They call the existing Sandcastle entry points under `.sandcastle/agent-workflows/` and use the decision modules in `app/modules/` for claim/status/handoff behavior.

## Pipelines

- `jenkins/agent-explore.Jenkinsfile`
- `jenkins/agent-implement.Jenkinsfile`
- `jenkins/agent-implement-spec.Jenkinsfile`
- `jenkins/agent-review.Jenkinsfile`

## Deployment-supplied configuration

No company-specific host, repo, runner label, or credential is hardcoded. Configure these per job:

- `AGENT_RUNNER_LABEL` (agent label / node label)
- `GITHUB_HOST` (GitHub Enterprise host)
- `GITHUB_REPO` (`owner/name`)
- `JENKINS_BASE_URL` (for run links posted back to issues/PRs)
- `FACTORY_PAT_CREDENTIAL_ID` (Secret text credential id)
- `OPENCODE_API_KEY_CREDENTIAL_ID` (Secret text credential id)

The PAT is only exposed to steps that read/write GitHub state or push/open PRs. Agent execution steps receive only `OPENCODE_API_KEY`.

## Triggers

- Explore: issue-label webhook (`agent:explore`) via GenericTrigger; manual replay supported with params.
- Implement: issue-label webhook (`agent:implement`).
- Implement spec: issue-label webhook (`agent:implement-spec`), 15-minute cron, and manual start with optional `SPEC_ISSUE_NUMBER`.
- Review: PR-label webhook (`agent:review`) for same-repo PRs only.

Webhook delivery from GitHub Enterprise to Jenkins is deployment wiring (job tokens / webhook plugin configuration).

## Concurrency / claims

- Explore: one batch at a time per job (`disableConcurrentBuilds`).
- Implement: serialized by ticket claim key (`agent-implement:<repo>#<issue>`), distinct branch per run.
- Implement spec: repo-wide queue lock by claim key (`agent-implement-spec:<repo>`); chains by dispatching next Jenkins run.
- Review: per-PR lock by claim key (`agent-review:<repo>#<pr>`); unrelated PRs may run on other executors.

Decision logic lives in:

- `app/modules/factory-control/` (claim keys, run links, status comment shape)
- `app/modules/spec-queue/` (decompose/frontier/drained/handoff)
- `app/modules/review-handoff/` (verdict/fallback/labels)

## Cutover

`.github/workflows/agent-*.yml` remain as behavioral reference. Per ticket #49 cutover, their live factory triggers/schedules should be disabled so Jenkins is the sole orchestrator in the target repository; this branch does not edit `.github/` (reviewer instruction left it untouched) so that cutover step is still pending.
