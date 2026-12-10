pipeline {
  agent { label params.AGENT_RUNNER_LABEL }

  options {
    disableConcurrentBuilds()
    timestamps()
  }

  parameters {
    string(name: 'AGENT_RUNNER_LABEL', defaultValue: '', description: 'Jenkins agent label provided by deployment')
    string(name: 'GITHUB_HOST', defaultValue: '', description: 'GitHub Enterprise host')
    string(name: 'GITHUB_REPO', defaultValue: '', description: 'Repository in owner/name form')
    string(name: 'JENKINS_BASE_URL', defaultValue: '', description: 'Jenkins base URL used for run links')
    string(name: 'FACTORY_PAT_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for FACTORY_PAT')
    string(name: 'OPENCODE_API_KEY_CREDENTIAL_ID', defaultValue: '', description: 'Credential id for OPENCODE_API_KEY')
    string(name: 'SPEC_ISSUE_NUMBER', defaultValue: '', description: 'Optional spec issue number for manual start')
    string(name: 'TRIGGER_SOURCE', defaultValue: 'manual', description: 'label|schedule|manual')
  }

  triggers {
    // 15-minute schedule; Jenkins is the sole live orchestrator.
    cron('H/15 * * * *')
    // GitHub Enterprise issue-label webhook delivers agent:implement-spec.
    GenericTrigger(
      genericVariables: [
        [key: 'ISSUE_NUMBER', value: '$.issue.number'],
        [key: 'ISSUE_LABEL', value: '$.label.name']
      ],
      causeString: 'GitHub issue label: $ISSUE_LABEL',
      tokenCredentialId: '',
      regexpFilterText: '$ISSUE_LABEL',
      regexpFilterExpression: '^agent:implement-spec$',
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
      steps { checkout scm; sh 'npm ci' }
    }

    stage('Claim spec queue') {
      steps {
        script {
          def src = params.SPEC_ISSUE_NUMBER?.trim() ? (params.TRIGGER_SOURCE ?: 'manual') : (params.TRIGGER_SOURCE ?: 'schedule')
          def specNum = params.SPEC_ISSUE_NUMBER?.trim() ? params.SPEC_ISSUE_NUMBER.trim() : ''
          def labelPart = (src == 'label') ? ',"label":"agent:implement-spec"' : ''
          def specPart = specNum ? ',"specIssueNumber":' + specNum : ''
          env.SPEC_TRIGGER_JSON = '{"kind":"implement-spec","repo":"' + params.GITHUB_REPO + '","source":"' + src + '"' + labelPart + specPart + '}'
          env.CLAIM_KEY = sh(script: """
            node --import tsx scripts/factory/decide.ts implement-spec-claim '${env.SPEC_TRIGGER_JSON}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).claimKey)"
          """, returnStdout: true).trim()
          env.RUN_URL = sh(script: """
            node --import tsx scripts/factory/decide.ts run-url '{"jenkinsBaseUrl":"${params.JENKINS_BASE_URL}","runId":"${env.BUILD_NUMBER}","jobName":"${env.JOB_BASE_NAME}"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).url)"
          """, returnStdout: true).trim()
        }
        echo "Claim: ${env.CLAIM_KEY}"
      }
    }

    stage('Survey queue (PAT only)') {
      steps {
        lock(resource: "${env.CLAIM_KEY}", inversePrecedence: false) {
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set -eu
              spec="${SPEC_ISSUE_NUMBER:-}"
              if [ -z "$spec" ]; then
                spec=$(gh issue list --state open --label "agent:implement-spec" --limit 1 --json number --jq '.[0].number // empty')
              fi
              if [ -z "$spec" ]; then
                echo '{"mode":"no-spec","spec":null,"ticket":null,"remaining":0}' > /tmp/queue-decision.json
                cat /tmp/queue-decision.json
                exit 0
              fi
              gh issue list --state all --label "spec:${spec}" --limit 100 \
                --json number,title,state,labels,body > /tmp/queue.json
              node --import tsx -e "
                const fs=require('fs');
                const {decideSpecQueue, parseQueueIssues}=await import('./app/modules/spec-queue/index.server.ts');
                const queue=JSON.parse(fs.readFileSync('/tmp/queue.json','utf8'));
                const decision=decideSpecQueue({requestedIssueNumber:Number(process.argv[1]), labelledIssueNumber:null}, parseQueueIssues(queue));
                fs.writeFileSync('/tmp/queue-decision.json', JSON.stringify(decision));
                console.log(JSON.stringify(decision));
              " "$spec"
            '''
          }
          script {
            def d = readJSON file: '/tmp/queue-decision.json'
            env.MODE = d.mode
            env.SPEC = d.spec?.toString() ?: ''
            env.TICKET = d.ticket?.toString() ?: ''
            env.REMAINING = d.remaining?.toString() ?: '0'
          }
          echo "mode=${env.MODE} spec=${env.SPEC} ticket=${env.TICKET} remaining=${env.REMAINING}"
        }
      }
    }

    stage('Decompose (agent, no writable GitHub token)') {
      when { expression { env.MODE == 'decompose' } }
      steps {
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            gh issue view "$SPEC" --json number,title,body --jq '"# " + .title + "\\n\\n" + .body' > /tmp/spec.md
          '''
        }
        withCredentials([string(credentialsId: params.OPENCODE_API_KEY_CREDENTIAL_ID, variable: 'OPENCODE_API_KEY')]) {
          sh '''
            set -eu
            export OUTPUT_DIR="$WORKSPACE/.factory-out"
            mkdir -p "$OUTPUT_DIR" /tmp/evidence
            npx tsx .sandcastle/agent-workflows/implement-spec/decompose.ts
          '''
        }
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            cp "$WORKSPACE/.factory-out/queue.json" /tmp/queue.json
            jq '.' /tmp/queue.json
            gh label create "spec:${SPEC}" --color BFD4F2 --description "A ticket in the queue for spec #${SPEC}" || true
            gh label create "agent:queued" --color FEF2C0 --description "Waiting for the implement-spec chain" || true
            total=$(jq '.tickets | length' /tmp/queue.json)
            shopt -s nullglob
            for i in $(seq 0 $((total - 1))); do
              title=$(jq -r ".tickets[$i].title" /tmp/queue.json)
              position=$(jq -r ".tickets[$i].position" /tmp/queue.json)
              shape=$(jq -r ".tickets[$i].shape" /tmp/queue.json)
              depends=$(jq -r ".tickets[$i].depends_on | join(\", \")" /tmp/queue.json)
              {
                echo "Part of #${SPEC}"
                echo ""
                echo "Position: ${position}"
                echo "Depends on: ${depends}"
                echo "Shape: ${shape}"
                echo ""
                echo "---"
                echo ""
                jq -r ".tickets[$i].body" /tmp/queue.json
              } > /tmp/ticket-body.md
              attach=()
              for png in /tmp/evidence/"${position}"-*.png; do attach+=(--attach "$png"); done
              gh issue create --title "$title" --body-file /tmp/ticket-body.md --label "spec:${SPEC}" --label "agent:queued" "${attach[@]}"
            done
            gh issue comment "$SPEC" --body "Decomposed into ${total} tickets, labelled \`spec:${SPEC}\`. The chain takes it from here. <!-- factory:status -->"
          '''
        }
      }
    }

    stage('Build frontier ticket') {
      when { expression { env.MODE == 'implement' } }
      steps {
        script { env.BRANCH = "agent/spec-${env.SPEC}-ticket-${env.TICKET}-${env.BUILD_NUMBER}" }
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            gh label create "agent:in-progress" --color FBCA04 --description "An agent is working on this right now" || true
            gh issue edit "$TICKET" --remove-label "agent:queued" --add-label "agent:in-progress"
            gh issue comment "$TICKET" --body "Building — [Jenkins run](${RUN_URL}). <!-- factory:status -->"
            gh issue view "$TICKET" --json number,title,body,comments \
              | jq '.comments |= map(select((.authorAssociation | IN("OWNER","MEMBER","COLLABORATOR")) and (.body | contains("<!-- factory:status -->") | not)))' > /tmp/ticket.json
            jq -r '"# " + .title + "\\n\\n" + .body + (if (.comments|length)>0 then "\\n\\n## Comments\\n" + ([.comments[] | "\\n### " + .author.login + " (" + .createdAt + ")\\n\\n" + .body + "\\n"] | join("")) else "" end)' /tmp/ticket.json > /tmp/ticket.md
            gh issue view "$SPEC" --json number,title,body --jq '"# Spec: " + .title + "\\n\\n" + .body' > /tmp/spec.md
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
        withCredentials([string(credentialsId: params.OPENCODE_API_KEY_CREDENTIAL_ID, variable: 'OPENCODE_API_KEY')]) {
          sh 'npx tsx .sandcastle/agent-workflows/implement-spec/build.ts'
        }
        sh '''
          set -eu
          BASE="$(cat /tmp/implement-base.sha)"
          commits=$(git rev-list --count "$BASE..HEAD")
          if [ "$commits" -eq 0 ]; then echo "No commit"; git status --short; exit 1; fi
          if [ -n "$(git status --porcelain)" ]; then echo "Dirty worktree"; git status --short; exit 1; fi
        '''
        withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
          sh '''
            set -eu
            auth="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
            git -c core.hooksPath=/dev/null -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $auth" push "https://github.com/${GH_REPO}.git" "HEAD:refs/heads/${BRANCH}"
            title=$(gh issue view "$TICKET" --json title --jq .title)
            [ -s /tmp/pr-body.md ] || echo "Built by the implement-spec chain." > /tmp/pr-body.md
            { echo ""; echo "---"; echo ""; echo "Closes #${TICKET}. Part of spec #${SPEC}."; echo "Built unattended by [this run](${RUN_URL}); nobody has read it yet."; } >> /tmp/pr-body.md
            shopt -s nullglob
            attach=()
            for png in /tmp/evidence/*.png; do attach+=(--attach "$png"); done
            gh pr create --draft --base main --head "$BRANCH" --title "$title" --body-file /tmp/pr-body.md "${attach[@]}" > /tmp/pr-url.txt
            gh label create "agent:review" --color 5319E7 --description "Ask the review workflow to read this pull request" || true
            gh pr edit "$BRANCH" --add-label "agent:review"
            gh issue close "$TICKET" --comment "Built and opened as a draft PR, $(cat /tmp/pr-url.txt), from \`${BRANCH}\` — [Jenkins run](${RUN_URL}). Closing so the queue moves on. <!-- factory:status -->"
            gh issue edit "$TICKET" --remove-label "agent:in-progress" || true
            echo shipped > /tmp/spec-outcome.txt
          '''
        }
      }
    }
  }

  post {
    failure {
      script {
        if (env.MODE == 'implement' && env.TICKET) {
          withCredentials([string(credentialsId: params.FACTORY_PAT_CREDENTIAL_ID, variable: 'GH_TOKEN')]) {
            sh '''
              set +e
              gh label create "agent:blocked" --color B60205 --description "An agent run failed here. Its comment says how to retry" || true
              gh issue edit "$TICKET" --add-label "agent:blocked" || true
              gh issue edit "$TICKET" --remove-label "agent:in-progress" || true
              gh issue comment "$TICKET" --body "The chain could not finish this one (**failed**) — [Jenkins run](${RUN_URL}). Left open and labelled for a person. The queue will skip past it. Take \`agent:blocked\` off to put it back in the queue. <!-- factory:status -->" || true
            '''
          }
        }
      }
    }
    always {
      script {
        // Chain: after decompose or implement (including parked failure), ask Jenkins for next survey.
        if ((env.MODE == 'decompose' || env.MODE == 'implement') && env.SPEC) {
          build job: env.JOB_NAME, wait: false, parameters: [
            string(name: 'AGENT_RUNNER_LABEL', value: params.AGENT_RUNNER_LABEL),
            string(name: 'GITHUB_HOST', value: params.GITHUB_HOST),
            string(name: 'GITHUB_REPO', value: params.GITHUB_REPO),
            string(name: 'JENKINS_BASE_URL', value: params.JENKINS_BASE_URL),
            string(name: 'FACTORY_PAT_CREDENTIAL_ID', value: params.FACTORY_PAT_CREDENTIAL_ID),
            string(name: 'OPENCODE_API_KEY_CREDENTIAL_ID', value: params.OPENCODE_API_KEY_CREDENTIAL_ID),
            string(name: 'SPEC_ISSUE_NUMBER', value: env.SPEC),
            string(name: 'TRIGGER_SOURCE', value: 'manual')
          ]
        }
      }
      cleanWs()
    }
  }
}
