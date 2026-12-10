pipeline {
  agent { label params.AGENT_RUNNER_LABEL }

  options {
    disableConcurrentBuilds()
    timestamps()
  }

  parameters {
    string(name: 'AGENT_RUNNER_LABEL', defaultValue: '', description: 'Jenkins agent label provided by deployment')
    string(name: 'GITHUB_HOST', defaultValue: '', description: 'GitHub Enterprise host, e.g. github.example.com')
    string(name: 'GITHUB_REPO', defaultValue: '', description: 'Repository in owner/name form')
    string(name: 'JENKINS_BASE_URL', defaultValue: '', description: 'Jenkins base URL used for run links')
    string(name: 'FACTORY_PAT_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for FACTORY_PAT')
    string(name: 'OPENCODE_API_KEY_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for OPENCODE_API_KEY')
    string(name: 'ISSUE_NUMBER', defaultValue: '', description: 'Issue number that received the agent:explore label (batch is read from repo state)')
  }

  triggers {
    // GitHub Enterprise issue-label webhook delivers agent:explore events to this job.
    GenericTrigger(
      genericVariables: [
        [key: 'ISSUE_NUMBER', value: '$.issue.number'],
        [key: 'ISSUE_LABEL', value: '$.label.name']
      ],
      causeString: 'GitHub issue label: $ISSUE_LABEL',
      tokenCredentialId: '',
      regexpFilterText: '$ISSUE_LABEL',
      regexpFilterExpression: '^agent:explore$',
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
        '''
      }
    }

    stage('Checkout') {
      steps {
        checkout scm
        sh 'npm ci'
      }
    }

    stage('Claim batch') {
      steps {
        script {
          env.CLAIM_KEY = sh(script: """
            node --import tsx scripts/factory/decide.ts explore-claim '{"kind":"explore","label":"agent:explore","repo":"${params.GITHUB_REPO}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).claimKey)"
          """, returnStdout: true).trim()
          env.RUN_URL = sh(script: """
            node --import tsx scripts/factory/decide.ts run-url '{"jenkinsBaseUrl":"${params.JENKINS_BASE_URL}","runId":"${env.BUILD_NUMBER}","jobName":"${env.JOB_BASE_NAME}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).url)"
          """, returnStdout: true).trim()
        }
        echo "Claim: ${env.CLAIM_KEY}"
      }
    }

    stage('List batch (PAT only)') {
      steps {
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            mkdir -p /tmp/explore
            sleep 5
            gh issue list --state open --label "agent:explore" --limit 100 \
              --json number,title,body,createdAt,comments \
              | jq 'map(.comments |= map(select(
                  (.authorAssociation | IN("OWNER", "MEMBER", "COLLABORATOR"))
                  and (.body | contains("<!-- factory:status -->") | not))))' \
              > /tmp/explore/issues.json
            jq -c '[.[].number] | sort' /tmp/explore/issues.json > /tmp/explore/batch.json
            cat /tmp/explore/batch.json
            if [ "$(cat /tmp/explore/batch.json)" != "[]" ]; then
              gh label create "agent:in-progress" --color FBCA04 --description "An agent is working on this right now" || true
              gh label create "agent:blocked" --color B60205 --description "An agent run failed here. Its comment says how to retry" || true
            fi
            for n in $(jq -r '.[]' /tmp/explore/batch.json); do
              gh issue edit "$n" --remove-label "agent:explore" || true
              gh issue edit "$n" --remove-label "agent:blocked" || true
              gh issue edit "$n" --add-label "agent:in-progress"
            done
          '''
        }
      }
    }

    stage('Explore (agent, no writable GitHub token)') {
      when { expression { return fileExists('/tmp/explore/batch.json') && readFile('/tmp/explore/batch.json').trim() != '[]' } }
      steps {
        withCredentials([string(credentialsId: params.OPENCODE_API_KEY_CREDENTIAL_ID, variable: 'OPENCODE_API_KEY')]) {
          sh '''
            set -eu
            export OUTPUT_DIR="$WORKSPACE/.factory-out"
            mkdir -p "$OUTPUT_DIR" /tmp/evidence
            npx tsx .sandcastle/agent-workflows/explore/explore.ts
          '''
        }
      }
    }

    stage('Apply plan (PAT only)') {
      when { expression { return fileExists('/tmp/explore/batch.json') && readFile('/tmp/explore/batch.json').trim() != '[]' } }
      steps {
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            # The plan is agent output; validate shape and apply only after validation.
            test -s "$WORKSPACE/.factory-out/plan.json"
            jq -e 'type=="object" and (.issues|type)=="array"' "$WORKSPACE/.factory-out/plan.json" >/dev/null

            BATCH="$(cat /tmp/explore/batch.json)"
            PLAN="$WORKSPACE/.factory-out/plan.json"
            # Refuse whole plan when it does not cover the batch exactly.
            PLAN_NUMBERS="$(jq -c '[.issues[].number] | sort' "$PLAN")"
            test "$PLAN_NUMBERS" = "$BATCH"

            shopt -s nullglob
            for row in $(jq -c '.issues | sort_by([.duplicate_of != null, .number]) | .[]' "$PLAN"); do
              n=$(jq -r '.number' <<<"$row")
              comment=$(jq -r '.comment' <<<"$row")
              dup=$(jq -r '.duplicate_of // empty' <<<"$row")
              if [ -n "$dup" ]; then
                next="Closed as duplicate of #$dup."
              else
                next="Explored. Settle the open questions, then label \`agent:implement\` yourself."
              fi
              printf '%s\n\n---\n\n_%s_ [Jenkins run](%s)\n' "$comment" "$next" "$RUN_URL" > /tmp/comment.md
              attach=()
              for png in /tmp/evidence/"$n"-*.png; do attach+=(--attach "$png"); done
              gh issue comment "$n" --body-file /tmp/comment.md "${attach[@]}"
              if [ -n "$dup" ]; then
                gh api --method PATCH "repos/$GH_REPO/issues/$n" -f state=closed -f state_reason=duplicate --silent || true
              fi
              gh issue edit "$n" --remove-label "agent:in-progress" || true
            done
          '''
        }
      }
    }
  }

  post {
    failure {
      script {
        if (fileExists('/tmp/explore/batch.json')) {
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set +e
              for n in $(jq -r '.[]' /tmp/explore/batch.json 2>/dev/null); do
                state=$(gh issue view "$n" --json labels --jq '.labels[].name' 2>/dev/null | grep -x 'agent:in-progress' || true)
                if [ -n "$state" ]; then
                  gh issue edit "$n" --add-label "agent:blocked" || true
                  gh issue edit "$n" --remove-label "agent:in-progress" || true
                  gh issue comment "$n" --body "Explore run **failed** — [Jenkins run](${RUN_URL}). Re-add \`agent:explore\` to retry. <!-- factory:status -->" || true
                fi
              done
            '''
          }
        }
      }
    }
    always {
      cleanWs()
    }
  }
}
