import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(process.cwd());

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("Jenkins factory wiring", () => {
  it("defines pipelines for all four tasks with required config params", () => {
    const files = [
      read("jenkins/agent-explore.Jenkinsfile"),
      read("jenkins/agent-implement.Jenkinsfile"),
      read("jenkins/agent-implement-spec.Jenkinsfile"),
      read("jenkins/agent-review.Jenkinsfile"),
    ];

    for (const content of files) {
      expect(content).toContain("AGENT_RUNNER_LABEL");
      expect(content).toContain("GITHUB_HOST");
      expect(content).toContain("GITHUB_REPO");
      expect(content).toContain("JENKINS_BASE_URL");
      expect(content).toContain("FACTORY_PAT_CREDENTIAL_ID");
      expect(content).toContain("OPENCODE_API_KEY_CREDENTIAL_ID");
      expect(content).not.toMatch(
        /github\.com\/ai-hero|company\.example|secrets\.[A-Z_]+/
      );
    }
  });

  it("invokes existing sandcastle entry points", () => {
    expect(read("jenkins/agent-explore.Jenkinsfile")).toContain(
      "npx tsx .sandcastle/agent-workflows/explore/explore.ts"
    );
    expect(read("jenkins/agent-implement.Jenkinsfile")).toContain(
      "npx tsx .sandcastle/agent-workflows/implement/implement.ts"
    );
    const spec = read("jenkins/agent-implement-spec.Jenkinsfile");
    expect(spec).toContain(
      "npx tsx .sandcastle/agent-workflows/implement-spec/decompose.ts"
    );
    expect(spec).toContain(
      "npx tsx .sandcastle/agent-workflows/implement-spec/build.ts"
    );
    expect(read("jenkins/agent-review.Jenkinsfile")).toContain(
      "npx tsx .sandcastle/agent-workflows/review/review.ts"
    );
  });

  it("uses decision modules for claims/handoffs and posts Jenkins run links", () => {
    expect(read("jenkins/agent-explore.Jenkinsfile")).toContain(
      "scripts/factory/decide.ts explore-claim"
    );
    expect(read("jenkins/agent-explore.Jenkinsfile")).toContain("Jenkins run");

    expect(read("jenkins/agent-implement.Jenkinsfile")).toContain(
      "scripts/factory/decide.ts implement-claim"
    );
    expect(read("jenkins/agent-implement.Jenkinsfile")).toContain(
      "implement-branch"
    );
    expect(read("jenkins/agent-implement.Jenkinsfile")).toContain(
      "Jenkins run"
    );

    const spec = read("jenkins/agent-implement-spec.Jenkinsfile");
    expect(spec).toContain("scripts/factory/decide.ts implement-spec-claim");
    expect(spec).toContain("decideSpecQueue");
    expect(spec).toContain("cron('H/15 * * * *')");
    expect(spec).toContain("SPEC_ISSUE_NUMBER");
    expect(spec).toContain("agent:implement-spec");
    expect(spec).toContain("build job: env.JOB_NAME");

    const review = read("jenkins/agent-review.Jenkinsfile");
    expect(review).toContain("scripts/factory/decide.ts review-claim");
    expect(review).toContain("decideReviewHandoff");
    expect(review).toContain("canReviewPullRequest");
    expect(review).toContain("agent:review");
  });

  it("keeps writable GitHub token out of agent execution stages", () => {
    const explore = read("jenkins/agent-explore.Jenkinsfile");
    const exploreAgent = explore
      .split("Explore (agent, no writable GitHub token)")[1]
      .split("stage('Apply plan")[0];
    expect(exploreAgent).not.toContain("FACTORY_PAT_CREDENTIAL_ID");
    expect(exploreAgent).toContain("OPENCODE_API_KEY_CREDENTIAL_ID");

    const impl = read("jenkins/agent-implement.Jenkinsfile");
    const implAgent = impl
      .split("Build (agent, no writable GitHub token)")[1]
      .split("Verify commit exists")[0];
    expect(implAgent).not.toContain("FACTORY_PAT_CREDENTIAL_ID");
    expect(implAgent).toContain("OPENCODE_API_KEY_CREDENTIAL_ID");

    const spec = read("jenkins/agent-implement-spec.Jenkinsfile");
    const decompose = spec
      .split("Decompose (agent, no writable GitHub token)")[1]
      .split("stage('Build frontier ticket')")[0];
    const decomposeAgentBlock = decompose
      .split("OPENCODE_API_KEY_CREDENTIAL_ID")[1]
      .split(
        "withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID"
      )[0];
    expect(decompose).toContain("OPENCODE_API_KEY_CREDENTIAL_ID");
    expect(decomposeAgentBlock).toContain("decompose.ts");
    expect(decomposeAgentBlock).not.toContain("gh issue");
  });
});
