import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const readYaml = (...segments) =>
  load(readFileSync(path.join(repositoryRoot, ...segments), "utf8"));

const workflow = readYaml(".github", "workflows", "deploy-api.yaml");
const devManifest = readYaml("apps", "lumi-api", "nais", "app", "dev.yaml");
const prodManifest = readYaml("apps", "lumi-api", "nais", "app", "prod.yaml");

const normalizeExpression = (expression) =>
  expression.replace(/\s+/g, " ").trim();
const expression = (value) => `\${{ ${value} }}`;
const findStep = (job, predicate) => job.steps.find(predicate);
const ci = readYaml(".github", "workflows", "ci.yaml");
const changes = ci.jobs.changes;
const filters = load(
  findStep(changes, (step) => step.id === "filter").with.filters,
);
const buildJob = workflow.jobs.build;
const scopeJob = workflow.jobs["deployment-scope"];

test("only green push CI from this repository can select an automatic deployment", () => {
  assert.equal(workflow.on.push, undefined);
  assert.deepEqual(workflow.on.workflow_run, {
    workflows: ["CI"],
    types: ["completed"],
    branches: ["main"],
  });
  assert.equal(
    normalizeExpression(scopeJob.if),
    normalizeExpression(`
      github.event_name == 'workflow_run' &&
      github.event.workflow_run.event == 'push' &&
      github.event.workflow_run.head_repository.full_name == github.repository &&
      github.event.workflow_run.path == '.github/workflows/ci.yaml' &&
      github.event.workflow_run.head_branch == 'main' &&
      github.event.workflow_run.conclusion == 'success'`),
  );
  assert.equal(
    scopeJob.steps[0].env.RUN_ID,
    expression("github.event.workflow_run.id"),
  );
  assert.deepEqual(buildJob.needs, ["production-ref", "deployment-scope"]);
  assert.equal(
    normalizeExpression(buildJob.if),
    normalizeExpression(`
      !cancelled() && (
        github.event_name == 'pull_request' ||
        (github.event_name == 'workflow_run' &&
          needs.deployment-scope.result == 'success' &&
          needs.deployment-scope.outputs.scope != 'skip') ||
        (github.event_name == 'workflow_dispatch' &&
          (inputs.target == 'dev' || needs.production-ref.result == 'success'))
      )`),
  );
  assert.equal(
    buildJob.steps[0].with.ref,
    expression(
      "inputs.ref || github.event.workflow_run.head_sha || github.sha",
    ),
  );
  assert.equal(
    buildJob.outputs.commit,
    expression("steps.checkout.outputs.commit"),
  );
  assert.equal(
    buildJob.steps.at(-1).with.push_image,
    expression("github.event_name != 'pull_request'"),
  );
  for (const job of ["deploy-dev", "deploy-prod"]) {
    assert.equal(
      workflow.jobs[job].steps[0].with.ref,
      expression("needs.build.outputs.commit"),
    );
    assert.match(workflow.jobs[job].if, /needs.build.result == 'success'/);
    assert.doesNotMatch(workflow.jobs[job].if, /pull_request/);
  }
  assert.deepEqual(workflow.jobs["deploy-prod"].needs, ["build", "deploy-dev"]);
  assert.equal(
    normalizeExpression(workflow.jobs["deploy-prod"].if),
    normalizeExpression(`
      !cancelled() && needs.build.result == 'success' && needs.deploy-dev.result == 'success' && (
        github.event_name == 'workflow_run' ||
        (github.event_name == 'workflow_dispatch' && inputs.target == 'prod')
      )`),
  );
});

test("manual prod requires a tested main SHA before checking out the requested revision", () => {
  const dashboard = readYaml(".github", "workflows", "deploy-dashboard.yaml");
  for (const deploy of [workflow, dashboard]) {
    const guard = deploy.jobs["production-ref"];
    assert.equal(guard.uses, "./.github/workflows/production-ref.yaml");
    assert.equal(
      guard.if,
      "github.event_name == 'workflow_dispatch' && inputs.target == 'prod'",
    );
    assert.equal(guard.with.ref, expression("inputs.ref"));
  }
  assert.equal(dashboard.jobs.checks.needs, "production-ref");
  assert.match(
    dashboard.jobs.checks.if,
    /inputs.target != 'prod' \|\| needs.production-ref.result == 'success'/,
  );
  const { steps } = readYaml(".github", "workflows", "production-ref.yaml").jobs
    .verify;
  const shell = (cmd, env) =>
    spawnSync("bash", ["-c", cmd], {
      env: { ...process.env, ...env },
      encoding: "utf8",
    }).status;
  assert.notEqual(shell(steps[0].run, { GITHUB_REF: "refs/tags/main" }), 0);
  assert.equal(shell(steps[0].run, { GITHUB_REF: "refs/heads/main" }), 0);
  assert.equal(steps[1].with.ref, expression("github.sha"));
  assert.equal(steps[2].env.COMMIT, expression("inputs.ref || github.sha"));
  const sha = "1".repeat(40);
  const run = (COMMIT, result, ancestor = "yes") =>
    shell(
      `
    git() { [[ "$*" == "merge-base --is-ancestor $COMMIT HEAD" && "$ancestor" == yes ]]; }
    gh() {
      [[ "$*" == *"--workflow ci.yaml --branch main --event push --commit $COMMIT --limit 1"* ]] || return 1
      echo "$result"
    }
    ${steps[2].run}`,
      { COMMIT, result, ancestor, GITHUB_REPOSITORY: "navikt/lumi" },
    );
  assert.equal(run(sha, `${sha} success`), 0);
  for (const bad of [
    "main",
    "prod-v1",
    "HEAD~1",
    sha.slice(0, 8),
    "",
    `${sha}\n`,
  ]) {
    assert.notEqual(run(bad, `${bad} success`), 0);
  }
  for (const result of [
    "",
    `${sha} failure`,
    `${sha} cancelled`,
    `${sha} null`,
    `${"2".repeat(40)} success`,
  ]) {
    assert.notEqual(run(sha, result), 0);
  }
  assert.notEqual(run(sha, `${sha} success`, "no"), 0);
});

test("API deploys are serialized per environment and prod uses the prod environment", () => {
  for (const [jobName, environment] of [
    ["deploy-dev", "dev"],
    ["deploy-prod", "prod"],
  ]) {
    assert.deepEqual(workflow.jobs[jobName].concurrency, {
      group: `deploy-api-${environment}`,
      "cancel-in-progress": false,
    });
    // A hanging deploy must not block the concurrency group indefinitely.
    assert.equal(workflow.jobs[jobName]["timeout-minutes"], 15);
  }
  assert.equal(workflow.concurrency, undefined);
  assert.equal(workflow.jobs.build.concurrency, undefined);
  assert.equal(workflow.jobs["deploy-prod"].environment, "prod");
});

test("API prod deploy applies the alert rules with the app manifest", () => {
  const deployStep = findStep(workflow.jobs["deploy-prod"], (step) =>
    step.uses?.startsWith("nais/deploy/actions/deploy@"),
  );
  assert.deepEqual(deployStep.env.RESOURCE.split(","), [
    "apps/lumi-api/nais/app/prod.yaml",
    "apps/lumi-api/nais/alerts/prod.yaml",
  ]);

  const alertRules = readYaml(
    "apps",
    "lumi-api",
    "nais",
    "alerts",
    "prod.yaml",
  );
  const rule = alertRules.spec.groups
    .flatMap((group) => group.rules)
    .find((candidate) => candidate.alert === "LumiApiNoAvailableReplicas");
  assert.ok(rule);
  assert.equal(
    rule.expr,
    'kube_deployment_status_replicas_available{namespace="team-esyfo",deployment="lumi-api"} == 0',
  );
  assert.equal(rule.for, "5m");
  assert.equal(rule.labels.namespace, "team-esyfo");
});

test("the CI scope covers API code, manifests and canceled predecessors", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumi-deploy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const record = changes.steps.find((step) => step.id === "deploy-scope");
  const upload = changes.steps.find(
    (step) => step.with?.name === "api-deploy-scope",
  );
  assert.equal(upload.if, record.if);
  assert.equal(
    upload.with.path,
    `${expression("runner.temp")}/api-deploy-scope`,
  );
  assert.equal(
    changes.outputs.api,
    expression("steps.deploy-scope.outputs.api || steps.filter.outputs.api"),
  );
  assert.equal(record.env.API_REQUIRED, expression("steps.filter.outputs.api"));
  assert.equal(
    record.env.API_IMAGE_REQUIRED,
    expression("steps.filter.outputs.api_image"),
  );
  assert.equal(
    record.env.API_DEPLOY_REQUIRED,
    expression("steps.filter.outputs.api_deploy"),
  );
  assert.deepEqual(workflow.on.pull_request.paths, filters.api_image);
  const buildSteps = buildJob.steps.slice(1);
  assert.equal(buildSteps.length, 4);
  for (const step of buildSteps)
    assert.equal(
      step.if,
      "needs.deployment-scope.outputs.scope != 'manifests'",
    );
  const env = {
    ...process.env,
    RUNNER_TEMP: dir,
    GITHUB_OUTPUT: path.join(dir, "out"),
    REPOSITORY: "navikt/lumi",
    BEFORE_SHA: "abc",
    NODE_REQUIRED: "false",
    FULL_CHAIN_REQUIRED: "false",
    DASHBOARD_DEPLOY_REQUIRED: "false",
    RUN_ID: "123",
    GITHUB_REPOSITORY: "navikt/lumi",
  };
  for (const [file, previous, expected] of [
    ["docs/index.md", 1, "skip"],
    ["apps/lumi-api/nais/app/prod.yaml", 1, "manifests"],
    ["apps/lumi-api/nais/alerts/prod.yaml", 1, "manifests"],
    ["apps/lumi-api/src/main/kotlin/App.kt", 1, "image"],
    ["apps/lumi-api/build.gradle.kts", 1, "image"],
    [".github/workflows/deploy-api.yaml", 1, "image"],
    ["docs/index.md", 0, "image"],
  ]) {
    const matches = (key) =>
      String(filters[key].some((pattern) => path.matchesGlob(file, pattern)));
    const result = spawnSync(
      "bash",
      ["-c", `gh() { echo ${previous}; }\n${record.run}`],
      {
        encoding: "utf8",
        env: {
          ...env,
          API_REQUIRED: matches("api"),
          API_IMAGE_REQUIRED: matches("api_image"),
          API_DEPLOY_REQUIRED: matches("api_deploy"),
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      readFileSync(path.join(dir, "api-deploy-scope"), "utf8").trim(),
      expected,
    );
    if (expected !== "skip")
      assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /^api=true$/m);
    writeFileSync(env.GITHUB_OUTPUT, "");
  }
  const download = scopeJob.steps[0].run;
  for (const scope of ["image", "skip", "manifests", "bad", ""]) {
    const result = spawnSync(
      "bash",
      [
        "-c",
        `
      gh() {
        [[ "$*" == 'run download 123 --repo navikt/lumi --name api-deploy-scope --dir '* ]] || return 1
        mkdir -p "$RUNNER_TEMP/scope"
        echo "$SCOPE" > "$RUNNER_TEMP/scope/api-deploy-scope"
      }
      ${download}`,
      ],
      { encoding: "utf8", env: { ...env, SCOPE: scope } },
    );
    assert.equal(
      result.status === 0,
      ["image", "skip", "manifests"].includes(scope),
      scope,
    );
  }
});

test("API deploys use WORKLOAD_IMAGE and manifests do not template an image", () => {
  assert.equal(devManifest.spec.image, undefined);
  assert.equal(prodManifest.spec.image, undefined);

  for (const jobName of ["deploy-dev", "deploy-prod"]) {
    const deployStep = findStep(workflow.jobs[jobName], (step) =>
      step.uses?.startsWith("nais/deploy/actions/deploy@"),
    );
    assert.equal(
      deployStep.env.WORKLOAD_IMAGE,
      "$" + "{{ needs.build.outputs.image }}",
    );
    assert.equal(deployStep.env.VAR, undefined);
  }
});

test("pull requests that only change app manifests skip Kotlin tests and full-chain", () => {
  const ciWorkflow = readYaml(".github", "workflows", "ci.yaml");
  const changesJob = ciWorkflow.jobs.changes;
  const filterStep = findStep(changesJob, (step) => step.id === "filter");
  const manifestStep = findStep(
    changesJob,
    (step) => step.id === "app-manifests",
  );

  assert.equal(manifestStep.if, "github.event_name == 'pull_request'");
  assert.equal(manifestStep.uses, filterStep.uses);
  assert.equal(manifestStep.with["predicate-quantifier"], "every");
  assert.equal(filterStep.with["predicate-quantifier"], undefined);
  const manifestPatterns = load(manifestStep.with.filters).outside;
  assert.deepEqual(manifestPatterns, [
    "!apps/lumi-api/nais/app/**",
    "!apps/lumi-submission-proxy/nais/**",
  ]);
  assert.equal(
    changesJob.outputs.app_manifests_only,
    "$" + "{{ steps.app-manifests.outputs.outside == 'false' }}",
  );

  for (const [jobName, output] of [
    ["api", "api"],
    ["full-chain", "full_chain"],
  ]) {
    assert.equal(
      normalizeExpression(ciWorkflow.jobs[jobName].if),
      normalizeExpression(`
        !cancelled() && (
          github.event_name == 'merge_group' ||
          (needs.changes.outputs.${output} == 'true' &&
            needs.changes.outputs.app_manifests_only != 'true')
        )
      `),
    );
  }

  // With predicate-quantifier every, a changed file counts only when it
  // matches every negated pattern, that is, when it is outside both folders.
  const touchesMoreThanAppManifests = (files) =>
    files.some((file) =>
      manifestPatterns.every(
        (pattern) => !path.matchesGlob(file, pattern.slice(1)),
      ),
    );
  assert.equal(
    touchesMoreThanAppManifests(["apps/lumi-api/nais/app/prod.yaml"]),
    false,
  );
  assert.equal(
    touchesMoreThanAppManifests([
      "apps/lumi-api/nais/app/dev.yaml",
      "apps/lumi-submission-proxy/nais/dev.yaml",
    ]),
    false,
  );
  // RetentionAlertRulesTest reads the alert rules, so they keep the tests.
  assert.equal(
    touchesMoreThanAppManifests(["apps/lumi-api/nais/alerts/prod.yaml"]),
    true,
  );
  assert.equal(
    touchesMoreThanAppManifests([
      "apps/lumi-api/nais/app/prod.yaml",
      "apps/lumi-api/src/main/kotlin/no/nav/lumi/Application.kt",
    ]),
    true,
  );
});

test("Nais files read by these guards run the release guards in CI", () => {
  const ciWorkflow = readYaml(".github", "workflows", "ci.yaml");
  const filters = load(
    findStep(ciWorkflow.jobs.changes, (step) => step.id === "filter").with
      .filters,
  );
  const coversFile = (patterns, file) =>
    patterns.some((pattern) => path.matchesGlob(file, pattern));

  // The node job does not run for API or proxy changes, so these files rely
  // on the lighter release-guards job.
  for (const file of [
    "apps/lumi-api/nais/app/dev.yaml",
    "apps/lumi-api/nais/app/prod.yaml",
    "apps/lumi-api/nais/alerts/prod.yaml",
    "apps/lumi-submission-proxy/nais/dev.yaml",
  ]) {
    assert.equal(coversFile(filters.node, file), false, file);
    assert.equal(coversFile(filters.release_guards, file), true, file);
  }
  assert.equal(
    ciWorkflow.jobs.changes.outputs.release_guards,
    "$" + "{{ steps.filter.outputs.release_guards }}",
  );

  const guardsJob = ciWorkflow.jobs["release-guards"];
  assert.equal(guardsJob.needs, "changes");
  assert.equal(
    normalizeExpression(guardsJob.if),
    normalizeExpression(`
      !cancelled() &&
      needs.changes.outputs.release_guards == 'true' &&
      needs.changes.outputs.node != 'true'
    `),
  );
  assert.ok(
    guardsJob.steps.some((step) => step.run === "pnpm run test:release-guards"),
  );
  assert.ok(ciWorkflow.jobs.required.needs.includes("release-guards"));
  assert.match(
    ciWorkflow.jobs.required.steps[0].run,
    /"release-guards=\$\{\{ needs\.release-guards\.result \}\}"/,
  );
});
