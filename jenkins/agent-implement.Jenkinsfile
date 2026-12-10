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
    string(name: 'ISSUE_NUMBER', defaultValue: '', description: 'Issue number labelled agent:implement')
  }

  triggers {
    // GitHub Enterprise issue-label webhook delivers agent:implement events to this job.
    GenericTrigger(
      genericVariables: [
        [key: 'ISSUE_NUMBER', value: '$.issue.number'],
        [key: 'ISSUE_LABEL', value: '$.label.name']
      ],
      causeString: 'GitHub issue label: $ISSUE_LABEL',
      tokenCredentialId: '',
      regexpFilterText: '$ISSUE_LABEL',
      regexpFilterExpression: '^agent:implement$',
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
          test -n "$ISSUE_NUMBER"
        '''
      }
    }

    stage('Checkout') {
      steps {
        checkout scm
        sh 'npm ci'
      }
    }

    stage('Claim ticket') {
      steps {
        script {
          env.CLAIM_KEY = sh(script: """
            node --import tsx scripts/factory/decide.ts implement-claim '{"kind":"implement","label":"agent:implement","repo":"${params.GITHUB_REPO}","issueNumber":${params.ISSUE_NUMBER}}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).claimKey)"
          """, returnStdout: true).trim()
          env.BRANCH = sh(script: """
            node --import tsx scripts/factory/decide.ts implement-branch '{"issueNumber":${params.ISSUE_NUMBER},"runId":"${env.BUILD_NUMBER}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).branch)"
          """, returnStdout: true).trim()
          env.RUN_URL = sh(script: """
            node --import tsx scripts/factory/decide.ts run-url '{"jenkinsBaseUrl":"${params.JENKINS_BASE_URL}","runId":"${env.BUILD_NUMBER}","jobName":"${env.JOB_BASE_NAME}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).url)"
          """, returnStdout: true).trim()
        }
        echo "Claim: ${env.CLAIM_KEY} branch=${env.BRANCH}"
      }
    }

    stage('Implement ticket (same-ticket serialized)') {
      steps {
        lock(resource: "${env.CLAIM_KEY}", inversePrecedence: false) {
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              gh label create "agent:in-progress" --color FBCA04 --description "An agent is working on this right now" || true
              gh label create "agent:blocked" --color B60205 --description "An agent run failed here. Its comment says how to retry" || true
              gh issue edit "$ISSUE_NUMBER" --remove-label "agent:implement" || true
              gh issue edit "$ISSUE_NUMBER" --remove-label "agent:blocked" || true
              gh issue edit "$ISSUE_NUMBER" --add-label "agent:in-progress"
              gh issue comment "$ISSUE_NUMBER" --body "Building issue #${ISSUE_NUMBER} — [Jenkins run](${RUN_URL}). <!-- factory:status -->"
            '''
          }

          // Read trusted ticket (PAT only). Agent never sees writable token.
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              gh issue view "$ISSUE_NUMBER" --json number,title,body,labels,comments \
                | jq '.comments |= map(select(
                    (.authorAssociation | IN("OWNER", "MEMBER", "COLLABORATOR"))
                    and (.body | contains("<!-- factory:status -->") | not)))' \
                > /tmp/ticket.json
              jq -r '
                "# " + .title + "\n\n" + .body
                + (if (.comments | length) > 0
                   then "\n\n## Comments\n"
                     + ([.comments[] | "\n### " + .author.login + " (" + .createdAt + ")\n\n" + .body + "\n"] | join(""))
                   else "" end)
              ' /tmp/ticket.json > /tmp/ticket.md
            '''
          }

          sh '''
            set -eu
            npm run db:migrate
            npm run db:seed
            git config user.name "agent-factory[bot]"
            git config user.email "agent-factory[bot]@users.noreply.github.com"
            git checkout -b "$BRANCH"
            git rev-parse HEAD > /tmp/implement-base.sha
            test "$(git config core.hooksPath)" = ".husky/_"
          '''

          // Build (agent, no writable GitHub token)
          withCredentials([string(credentialsId: params.OPENCODE_API_KEY_CREDENTIAL_ID, variable: 'OPENCODE_API_KEY')]) {
            sh 'npx tsx .sandcastle/agent-workflows/implement/implement.ts'
          }

          // Verify commit exists
          sh '''
            set -eu
            BASE="$(cat /tmp/implement-base.sha)"
            commits=$(git rev-list --count "$BASE..HEAD")
            if [ "$commits" -eq 0 ]; then
              echo "The agent finished without committing anything." >&2
              git status --short
              exit 1
            fi
            if [ -n "$(git status --porcelain)" ]; then
              echo "The agent left uncommitted changes." >&2
              git status --short
              exit 1
            fi
            git log --oneline "$BASE..HEAD"
          '''

          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              auth="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
              git -c core.hooksPath=/dev/null \
                -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $auth" \
                push "https://github.com/${GH_REPO}.git" "HEAD:refs/heads/${BRANCH}"

              title="$(gh issue view "$ISSUE_NUMBER" --json title --jq .title)"
              body_file=/tmp/pr-body.md
              [ -s "$body_file" ] || echo "Built by the implementer workflow." > "$body_file"
              {
                echo ""
                echo "---"
                echo ""
                echo "Closes #${ISSUE_NUMBER}. Built unattended by [this run](${RUN_URL})."
                echo "Nobody has read this yet. That is what the draft state is for."
              } >> "$body_file"
              shopt -s nullglob
              attach=()
              for png in /tmp/evidence/*.png; do attach+=(--attach "$png"); done
              gh pr create --draft --base main --head "$BRANCH" --title "$title" --body-file "$body_file" "${attach[@]}" > /tmp/pr-url.txt
              cat /tmp/pr-url.txt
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
          gh issue edit "$ISSUE_NUMBER" --add-label "agent:blocked" || true
          gh issue comment "$ISSUE_NUMBER" --body "Implementer run **failed** — [Jenkins run](${RUN_URL}). Re-add \`agent:implement\` to retry. <!-- factory:status -->" || true
        '''
      }
    }
    success {
      withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
        sh '''
          set +e
          pr_url="$(cat /tmp/pr-url.txt 2>/dev/null || true)"
          where=""
          [ -n "$pr_url" ] && where=" Pull request: ${pr_url}, from \`${BRANCH}\`."
          gh issue comment "$ISSUE_NUMBER" --body "Implementer run **succeeded** — [Jenkins run](${RUN_URL}).${where} <!-- factory:status -->" || true
        '''
      }
    }
    always {
      withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
        sh 'gh issue edit "$ISSUE_NUMBER" --remove-label "agent:in-progress" || true'
      }
      cleanWs()
    }
  }
}
