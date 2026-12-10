pipeline {
  agent { label params.AGENT_RUNNER_LABEL }

  options {
    timestamps()
  }

  parameters {
    string(name: 'AGENT_RUNNER_LABEL', defaultValue: '', description: 'Jenkins agent label provided by deployment')
    string(name: 'GITHUB_HOST', defaultValue: '', description: 'GitHub Enterprise host')
    string(name: 'GITHUB_REPO', defaultValue: '', description: 'Repository in owner/name form')
    string(name: 'JENKINS_BASE_URL', defaultValue: '', description: 'Jenkins base URL used for run links')
    string(name: 'FACTORY_PAT_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for FACTORY_PAT')
    string(name: 'OPENCODE_API_KEY_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for OPENCODE_API_KEY')
    string(name: 'PR_NUMBER', defaultValue: '', description: 'Pull request number labelled agent:review')
    string(name: 'PR_HEAD_BRANCH', defaultValue: '', description: 'PR head branch')
    string(name: 'PR_BASE_REF', defaultValue: '', description: 'PR base ref')
    string(name: 'PR_HEAD_SHA', defaultValue: '', description: 'PR head sha to review')
    string(name: 'PR_AUTHOR_ASSOCIATION', defaultValue: '', description: 'PR author association')
    string(name: 'PR_REPO', defaultValue: '', description: 'PR head repo full name; must match target repo for same-repo review')
  }

  triggers {
    // GitHub Enterprise PR-label webhook delivers agent:review for same-repo PRs.
    GenericTrigger(
      genericVariables: [
        [key: 'PR_NUMBER', value: '$.pull_request.number'],
        [key: 'PR_LABEL', value: '$.label.name'],
        [key: 'PR_HEAD_BRANCH', value: '$.pull_request.head.ref'],
        [key: 'PR_BASE_REF', value: '$.pull_request.base.ref'],
        [key: 'PR_HEAD_SHA', value: '$.pull_request.head.sha'],
        [key: 'PR_AUTHOR_ASSOCIATION', value: '$.pull_request.author_association'],
        [key: 'PR_REPO', value: '$.pull_request.head.repo.full_name']
      ],
      causeString: 'GitHub PR label: $PR_LABEL',
      tokenCredentialId: '',
      regexpFilterText: '$PR_LABEL',
      regexpFilterExpression: '^agent:review$',
      printContributedVariables: false,
      printPostContent: false
    )
  }

  environment {
    GH_HOST = "${params.GITHUB_HOST}"
    GH_REPO = "${params.GITHUB_REPO}"
  }

  stages {
    stage('Validate config') {
      steps {
        sh '''
          set -eu
          test -n "$AGENT_RUNNER_LABEL"
          test -n "$GITHUB_HOST"
          test -n "$GITHUB_REPO"
          test -n "$JENKINS_BASE_URL"
          test -n "$FACTORY_PAT_CREDENTIAL_ID"
          test -n "$OPENCODE_API_KEY_CREDENTIAL_ID"
          test -n "$PR_NUMBER"
          test -n "$PR_HEAD_BRANCH"
          test -n "$PR_BASE_REF"
          test -n "$PR_HEAD_SHA"
          test -n "$PR_REPO"
        '''
      }
    }

    stage('Checkout PR head') {
      steps {
        checkout scm
        sh '''
          set -eu
          git fetch origin "$PR_HEAD_BRANCH" "$PR_BASE_REF"
          git checkout "$PR_HEAD_SHA"
          npm ci
        '''
      }
    }

    stage('Claim review (same-PR serialization)') {
      steps {
        script {
          env.CLAIM_KEY = sh(script: """
            node --import tsx scripts/factory/decide.ts review-claim '{"kind":"review","label":"agent:review","repo":"${params.GITHUB_REPO}","prNumber":${params.PR_NUMBER},"prAuthorAssociation":"${params.PR_AUTHOR_ASSOCIATION}","prRepo":"${params.PR_REPO}","headRef":"${params.PR_HEAD_BRANCH}","headSha":"${params.PR_HEAD_SHA}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).claimKey)"
          """, returnStdout: true).trim()
          env.RUN_URL = sh(script: """
            node --import tsx scripts/factory/decide.ts run-url '{"jenkinsBaseUrl":"${params.JENKINS_BASE_URL}","runId":"${env.BUILD_NUMBER}","jobName":"${env.JOB_BASE_NAME}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).url)"
          """, returnStdout: true).trim()
        }
        echo "Claim: ${env.CLAIM_KEY}"
      }
    }

    stage('Review') {
      steps {
        lock(resource: "${env.CLAIM_KEY}", inversePrecedence: false) {
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              # Same-repo + trusted-author gate via factory-control decision surface.
              node --import tsx -e "
                const {canReviewPullRequest}=await import('./app/modules/factory-control/index.server.ts');
                const ok=canReviewPullRequest({repo:process.argv[1],prRepo:process.argv[2],prAuthorAssociation:process.argv[3]});
                if(!ok){ console.error('PR not eligible for review (same-repo trusted author required)'); process.exit(2); }
              " "$GH_REPO" "$PR_REPO" "$PR_AUTHOR_ASSOCIATION"

              gh label create "agent:in-progress" --color FBCA04 --description "An agent is working on this right now" || true
              gh label create "agent:blocked" --color B60205 --description "An agent run failed here. Its comment says how to retry" || true
              gh pr edit "$PR_NUMBER" --remove-label "agent:review" || true
              gh pr edit "$PR_NUMBER" --remove-label "agent:blocked" || true
              gh pr edit "$PR_NUMBER" --add-label "agent:in-progress"

              # Collect primary sources (no PR body as spec source beyond ticket link).
              gh pr view "$PR_NUMBER" --json body,title --jq '.body' > /tmp/pr-body.md
              gh pr view "$PR_NUMBER" --json title --jq '.title' > /tmp/pr-title.txt
              issue=$(grep -oiE '(closes|fixes|resolves) #[0-9]+' /tmp/pr-body.md | head -n1 | grep -oE '[0-9]+' || true)
              if [ -n "$issue" ]; then
                gh issue view "$issue" --json number,title,body --jq '"# Ticket #" + (.number|tostring) + ": " + .title + "\\n\\n" + .body' > /tmp/review-spec.md
              else
                echo "No spec available: this PR does not say which ticket it closes." > /tmp/review-spec.md
              fi
            '''
          }

          sh '''
            set -eu
            npm run db:migrate
            npm run db:seed
            git config user.name "agent-factory[bot]"
            git config user.email "agent-factory[bot]@users.noreply.github.com"
            git checkout -B "$PR_HEAD_BRANCH"
            test "$(git config core.hooksPath)" = ".husky/_"
            git rev-parse HEAD > /tmp/review-head.sha
          '''

          withCredentials([string(credentialsId: params.OPENCODE_API_KEY_CREDENTIAL_ID, variable: 'OPENCODE_API_KEY')]) {
            sh '''
              set -eu
              export OUTPUT_DIR="$WORKSPACE/.factory-out"
              mkdir -p "$OUTPUT_DIR" /tmp/evidence
              export BASE_REF="$PR_BASE_REF"
              export PR_NUMBER="$PR_NUMBER"
              export BRANCH="$PR_HEAD_BRANCH"
              npx tsx .sandcastle/agent-workflows/review/review.ts
            '''
          }

          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              before="$(cat /tmp/review-head.sha)"
              after="$(git rev-parse HEAD)"
              fixes_committed=false
              push_succeeded=false
              fallback_url=""
              if [ "$before" != "$after" ]; then
                fixes_committed=true
                if [ -n "$(git status --porcelain)" ]; then
                  echo "::warning::review left uncommitted changes; only commits are pushed" >&2 || true
                  git status --short
                fi
                auth="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
                if git -c core.hooksPath=/dev/null -c "http.https://${GITHUB_HOST}/.extraheader=AUTHORIZATION: basic $auth" push "https://${GITHUB_HOST}/${GH_REPO}.git" "HEAD:refs/heads/${PR_HEAD_BRANCH}"; then
                  push_succeeded=true
                else
                  node --import tsx -e "
                    const fs=require('fs');
                    const {decideReviewHandoff}=await import('./app/modules/review-handoff/index.server.ts');
                    const d=decideReviewHandoff({
                      repo: process.env.GH_REPO,
                      prNumber: Number(process.env.PR_NUMBER),
                      baseRef: process.env.PR_BASE_REF,
                      headBranch: process.env.PR_HEAD_BRANCH,
                      runId: process.env.BUILD_NUMBER,
                      runUrl: process.env.RUN_URL,
                      fixesCommitted: true,
                      pushSucceeded: false,
                      verdict: fs.existsSync('/tmp/review-verdict.md') && fs.readFileSync('/tmp/review-verdict.md','utf8').trim() ? {result: (fs.readFileSync('/tmp/review-verdict.md','utf8').includes('## Standards: PASS') && fs.readFileSync('/tmp/review-verdict.md','utf8').includes('## Spec: PASS')) ? 'pass':'fail', body: fs.readFileSync('/tmp/review-verdict.md','utf8')} : null,
                      prTitle: process.env.PR_TITLE || undefined,
                      inlineFindings: []
                    });
                    fs.writeFileSync('/tmp/review-fallback.md', d.push.fallbackPr.body);
                    fs.writeFileSync('/tmp/fallback-branch.txt', d.push.branch);
                  "
                  fallback_branch="$(cat /tmp/fallback-branch.txt)"
                  git -c core.hooksPath=/dev/null -c "http.https://${GITHUB_HOST}/.extraheader=AUTHORIZATION: basic $auth" push "https://${GITHUB_HOST}/${GH_REPO}.git" "HEAD:refs/heads/${fallback_branch}"
                  gh pr create --draft --base "$PR_BASE_REF" --head "$fallback_branch" --title "$(gh pr view "$PR_NUMBER" --json title --jq .title) (review run ${BUILD_NUMBER})" --body-file /tmp/review-fallback.md > /tmp/fallback-url.txt
                  fallback_url="$(cat /tmp/fallback-url.txt)"
                fi
              fi

              verdict_present=false
              verdict_result="fail"
              verdict_body=""
              if [ -s /tmp/review-verdict.md ]; then
                verdict_present=true
                verdict_body="$(cat /tmp/review-verdict.md)"
                if grep -q "## Standards: PASS" /tmp/review-verdict.md && grep -q "## Spec: PASS" /tmp/review-verdict.md; then
                  verdict_result="pass"
                else
                  verdict_result="fail"
                fi
              fi

              export FIXES_COMMITTED="$fixes_committed"
              export PUSH_SUCCEEDED="$push_succeeded"
              export FALLBACK_URL="$fallback_url"
              export VERDICT_PRESENT="$verdict_present"
              export VERDICT_RESULT="$verdict_result"
              export PR_TITLE="$(cat /tmp/pr-title.txt 2>/dev/null || true)"

              node --import tsx -e "
                const fs=require('fs');
                const {decideReviewHandoff}=await import('./app/modules/review-handoff/index.server.ts');
                const input={
                  repo: process.env.GH_REPO,
                  prNumber: Number(process.env.PR_NUMBER),
                  baseRef: process.env.PR_BASE_REF,
                  headBranch: process.env.PR_HEAD_BRANCH,
                  runId: process.env.BUILD_NUMBER,
                  runUrl: process.env.RUN_URL,
                  fixesCommitted: process.env.FIXES_COMMITTED==='true',
                  pushSucceeded: process.env.PUSH_SUCCEEDED==='true',
                  verdict: process.env.VERDICT_PRESENT==='true' ? {result: process.env.VERDICT_RESULT, body: fs.readFileSync('/tmp/review-verdict.md','utf8')} : null,
                  prTitle: process.env.PR_TITLE || undefined,
                  inlineFindings: fs.existsSync(process.env.WORKSPACE + '/.factory-out/review-comments.json') ? ((JSON.parse(fs.readFileSync(process.env.WORKSPACE + '/.factory-out/review-comments.json','utf8')).comments) || []) : []
                };
                const d = decideReviewHandoff(input);
                fs.writeFileSync('/tmp/review-handoff.json', JSON.stringify(d));
                console.log(JSON.stringify({status:d.status, mode:d.push.mode, markReady:d.verdict.markOriginalPrReady, blocked:d.verdict.blocked}));
              "

              status=$(node -e "process.stdout.write(JSON.parse(require('fs').readFileSync('/tmp/review-handoff.json','utf8')).status)")
              mark_ready=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync('/tmp/review-handoff.json','utf8')).verdict.markOriginalPrReady))")
              blocked=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync('/tmp/review-handoff.json','utf8')).verdict.blocked))")
              mode=$(node -e "process.stdout.write(JSON.parse(require('fs').readFileSync('/tmp/review-handoff.json','utf8')).push.mode)")

              if [ ! -s /tmp/review-verdict.md ]; then
                echo "The review run produced no verdict. See the logs. Re-add \`agent:review\` to retry." > /tmp/review-verdict.md
              fi
              if [ "$mode" = "fallback" ]; then
                {
                  echo ""
                  echo "---"
                  echo ""
                  echo "The fixes could not be pushed to \`${PR_HEAD_BRANCH}\` because it moved during the run."
                  echo "They are on ${fallback_url} instead. This PR is left as it was."
                } >> /tmp/review-verdict.md
              fi
              gh pr comment "$PR_NUMBER" --body-file /tmp/review-verdict.md

              # Inline findings on the reviewed diff, when present.
              if [ -s "$WORKSPACE/.factory-out/review-comments.json" ]; then
                jq -c '.' "$WORKSPACE/.factory-out/review-comments.json" > /tmp/review-comments.json || true
                # Post as a review when body has comments; ignore malformed/empty output.
                if jq -e '.comments and (.comments|length)>0' /tmp/review-comments.json >/dev/null 2>&1; then
                  target_pr="$PR_NUMBER"
                  if [ "$mode" = "fallback" ] && [ -s /tmp/fallback-url.txt ]; then
                    target_pr=$(gh pr view "$(cat /tmp/fallback-url.txt)" --json number --jq .number 2>/dev/null || echo "$PR_NUMBER")
                  fi
                  gh api -X POST "repos/${GH_REPO}/pulls/${target_pr}/reviews" --input /tmp/review-comments.json || true
                fi
              fi

              if [ "$mark_ready" = "true" ]; then
                gh pr ready "$PR_NUMBER" || true
              fi
              if [ "$blocked" = "true" ] || [ "$status" = "blocked" ]; then
                gh pr edit "$PR_NUMBER" --add-label "agent:blocked" || true
              fi
              gh pr edit "$PR_NUMBER" --remove-label "agent:in-progress" || true
            '''
          }
        }
      }
    }
  }

  post {
    failure {
      withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
        sh '''
          set +e
          gh pr edit "$PR_NUMBER" --add-label "agent:blocked" || true
          gh pr edit "$PR_NUMBER" --remove-label "agent:in-progress" || true
          if [ ! -s /tmp/review-verdict.md ]; then
            echo "Review run **failed** — [Jenkins run](${RUN_URL}). Re-add \`agent:review\` to retry. <!-- factory:status -->" > /tmp/review-verdict.md
            gh pr comment "$PR_NUMBER" --body-file /tmp/review-verdict.md || true
          fi
        '''
      }
    }
    always {
      cleanWs()
    }
  }
}
