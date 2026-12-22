# BigQuery export

Lumi copies a team's survey responses into a BigQuery dataset in the team's own GCP
project ([ADR 0007](../../../../docs/adr/0007-teameid-bigquery-eksport.md)). The team
creates the dataset, labels it `lumi-team=<team>` and grants Lumi's service account
`roles/bigquery.dataEditor` on that dataset only. Lumi writes `innsendinger` (one row
per submission) and `svarverdier` (one row per value, including a TEXT marker).
See the [team guide](../../../../docs/dashboard/bigquery.md).

## Upgrading the dev pilot

Deploy the API first. Wait for all replicas to use the new version before
deploying the dashboard. Do not roll back to an API that ignores either
survey selection or per-survey free text.

- V30 keeps the existing dataset and pseudonym key, leaves all surveys selected,
  turns off text from the separate table and queues a refresh for active exports.
- V31 keeps the dataset, key and survey selection. It clears previous global
  free-text approvals and queues a refresh only for active exports that had
  one. Check that the refresh succeeds before assuming the old text is gone.
  Teams must opt in again per survey. A stale dashboard sending only the old
  `includeFreeText` flag cannot enable text. Reload the page before saving.

After writing both tables, Lumi removes only the old `fritekst` and `svar`
tables labelled for this team. Check the run status and both row counts.
A failed load leaves the old tables in place. Cleanup failures are retried.
Point existing queries and views at `svarverdier`. Review inherited access
and any views before enabling text. Table grants on `svar` do not carry over.
Do not recreate the dataset or rerun the setup SQL.

## How it runs

- `LUMI_BIGQUERY_EXPORT_ENABLED=true` turns the export on. A missing or false value
  turns it off: the dashboard shows the export as unavailable and no runs start.
- `LUMI_BIGQUERY_EXPORT_PILOT_TEAMS` is an optional comma-separated list. When it is set,
  only those teams can set up or run an export. Teams outside the list can still stop
  an export they already have.
- `LUMI_BIGQUERY_EXPORT_FREE_TEXT_TEAMS` is `*` in dev and production. Every team can
  opt in per survey. A comma-separated list restricts the option to those teams.
  Leaving it unset disables free text for all teams. Remove this variable before
  rolling back to an API version that does not check PVK confirmation.
- The API requires `freeTextPvkConfirmed: true` when a team adds free text for any
  app and survey pair or moves an export with free text to a new project or dataset.
  One checkbox covers the whole selection. The team confirms that its PVK covers
  free text in BigQuery and that it checked who can read `svarverdier`. The flag
  applies only to the save request. Keeping or narrowing the free text selection
  at the same destination requires no new confirmation.
- `selected_surveys` is either null for all surveys (including future surveys)
  or a list of up to 200 app and survey ID pairs.
- `free_text_surveys` (`freeTextSurveys` in the API) defaults to an empty list.
  It holds up to 200 pairs within the export, even when `selected_surveys` is
  null. Lumi checks each new pair against responses in the 12-month window.
  The matching survey definition must contain a TEXT field. Without a matching
  definition, Lumi checks the submitted field types. The next successful
  refresh clears `fritekst` and `maskert` for each pair the team removed from
  `free_text_surveys` or for all pairs if the team lost permission to export text.
- Changing either list queues a full refresh of both tables, even if an
  earlier run is still pending. The worker checks for
  superseded settings before finalizing each load. Jobs already submitted may
  still finish. Check the next successful refresh for the current selection.
- Load jobs run in Lumi's team project (`GCP_TEAM_PROJECT_ID`, falling back to
  `GOOGLE_CLOUD_PROJECT`; Nais sets both). The manifests grant `roles/bigquery.jobUser`
  there through `gcp.permissions`. No dataset roles are granted by the manifest.
- Every replica polls every 30 seconds. The PostgreSQL advisory lock `7316244190552`
  lets only one replica export at a time. Teams run one after another, and a run that
  takes more than 30 minutes is stopped and counted as failed.
- A run holds one connection from the main pool: the snapshot runs on the connection
  that holds the lock. Status updates borrow a second connection for a moment. With the
  small pool in dev, the dashboard can still wait for a connection while a run reads.
- Each destination is exported once a night after 01:00 Norwegian time, which is
  outside the Cloud SQL maintenance window. Saving settings, choosing
  **Oppdater tabellene nå** or deleting responses in the dashboard queues a run. A queued
  run starts at most once per five minutes per team. The latest start per team is kept in
  `bigquery_export.team_runs`, which moving the export or stopping it and setting it up
  again does not reset. A failed run is retried after one hour, then after twice as long
  each time, up to 24 hours.
- A run still marked as running when a replica takes the lock was cut off, for example
  by a pod restart. It is counted as a failed run with `INTERNAL_ERROR`, so the backoff
  applies instead of an immediate retry. A run someone requested in the meantime still
  starts, at most once per five minutes.
- Before every run, Lumi checks that the project is the team's own in Nais API
  (cached for an hour), that Lumi may run jobs in its own project (a dry-run query), and
  that the dataset label, the location (`europe-north1`), the time travel window and the
  tables match. When a check cannot be made, for example because Nais API does not
  answer, nothing is written.
- A run reads the team's responses inside the 12-month window in one `REPEATABLE READ`
  snapshot and streams them to BigQuery with resumable uploads. Missing tables are
  created first, with labels and an expiry. Each load job then replaces the rows of one
  table with `WRITE_TRUNCATE`, and an empty table is emptied with `TRUNCATE TABLE`.
  Neither deletes the table, so the access teams have granted on it stays.
- If a connection breaks during an upload or BigQuery returns a server error, Lumi checks the
  [upload status](https://cloud.google.com/bigquery/docs/reference/api-uploads#resume-upload)
  in the same session. Only bytes beyond the confirmed offset are sent again.
  If the final request already completed, Lumi follows the existing job. An
  inconclusive status check fails the run.
- Lumi stores the id of every load and TRUNCATE job in `pending_job_ids` before it
  starts the job, and removes it once it has seen the job finish. If an answer is lost,
  a status lookup fails or a run gives up at its deadline, the id stays. The next run for
  the team asks BigQuery about each stored job before it writes anything: a job that is
  done, or that BigQuery never created, is forgotten, and a job that still runs makes the
  run fail with `LOAD_FAILED` and try again later. An old job can therefore not overwrite
  newer data or bring back deleted rows. A stop waits for the stored jobs too, see
  [Stopping an export](#stopping-an-export). To see the stored jobs:
  `SELECT team, pending_job_ids FROM bigquery_export.destinations;`
- Lumi replaces `svarverdier` first, then `innsendinger`. A run that fails
  halfway leaves tables from different runs until the next run. `oppdatert_tidspunkt`
  shows which run wrote each table.
- Every time Lumi writes a table, it sets the table to expire seven days later. If
  exports stop for any reason, the copies disappear on their own. When a table is
  deleted or expires, the access granted on it on Datamarkedsplassen goes with it. If a
  table stays missing for seven days, Datamarkedsplassen removes the dataset and its
  Metabase database.
- Lumi only overwrites or deletes tables labelled `lumi-eksport=v1` and `lumi-team=<team>`.
  When a team saves a new destination, the dataset must hold only Lumi's tables (views
  are allowed). Removing free text on the same dataset skips the destination
  checks, so teams can opt out even when BigQuery or Nais API is unavailable.

## Stopping an export

**Stopp eksporten** marks the export as stopping (`stop_requested_at`). From then on no
run starts, and the dashboard cannot request a run or change the settings: the API
answers 409. Lumi then finishes the stop while it holds the export lock, so no run is
writing:

1. It asks BigQuery about every job in `pending_job_ids`. A job that is done, or that
   BigQuery never created, is forgotten. Every job that still runs is cancelled, and the
   stop waits for them.
2. It deletes the tables it wrote for the team.
3. It deletes the row with the settings. The latest start in `team_runs` stays.

The stop request does this itself if it gets the lock, and waits at most 15 seconds for
BigQuery. Otherwise the dashboard shows **Lumi stopper eksporten**, and the scheduler
finishes the stop on its next poll, or before the next team's run when a batch is going
on. An attempt that cannot finish, for example because BigQuery does not answer, is tried
again five minutes later (`stop_attempted_at`). If Lumi has lost access to the dataset,
the stop finishes without deleting the tables, which then expire seven days after Lumi
last wrote them. After 48 hours a stop finishes even if BigQuery never answers, and Lumi
still asks BigQuery to cancel the jobs. By then every job Lumi started has ended, since
BigQuery ends a job within a day, queue and retries included. Such a stop is logged as a
warning, with the jobs and tables it left.

A stopping export is left out of the per-team metrics, so it never raises the alerts.
Stops that have not finished yet:

```sql
SELECT team, stop_requested_at, stop_attempted_at, pending_job_ids
FROM bigquery_export.destinations
WHERE stop_requested_at IS NOT NULL;
```

The logs name each attempt with `BigQuery export stop` and the team.

## Problem codes

The dashboard shows these codes to the team. Codes marked *Team* need the team to
change something in its own project. Lumi retries them, but they keep failing until the
team acts.

| Code | Meaning | Who acts |
| --- | --- | --- |
| `PROJECT_NOT_TEAM_PROJECT` | The project is not the team's own project in Nais | Team |
| `DATASET_NOT_FOUND` | The dataset does not exist | Team |
| `DATASET_ACCESS_DENIED` | Lumi's service account cannot read the dataset | Team |
| `DATASET_WRONG_LOCATION` | The dataset is not in `europe-north1` | Team |
| `DATASET_TEAM_LABEL_MISSING` / `_MISMATCH` | The `lumi-team` label is missing or names another team | Team |
| `TABLE_WRITE_DENIED` | Lumi cannot create, load, empty or delete tables in the dataset | Team |
| `TABLE_NOT_CREATED_BY_LUMI` | A table with one of Lumi's names exists without Lumi's labels | Team |
| `DATASET_NOT_DEDICATED` | The dataset holds tables Lumi did not create (checked when saving) | Team |
| `DATASET_TIME_TRAVEL_TOO_LONG` | The dataset keeps deleted rows for more than 48 hours | Team |
| `TEAM_PROJECT_UNKNOWN` | Nais API did not answer, so the project could not be checked | Lumi |
| `EXPORT_JOB_DENIED` | Lumi may not run jobs in its own project | Lumi |
| `FREE_TEXT_NOT_REMOVED` | Both tables were written but cleanup of the legacy `fritekst` table failed. Check access and retry the export. | Lumi |
| `BIGQUERY_UNAVAILABLE` | BigQuery or the metadata server did not answer | Lumi |
| `LOAD_FAILED` | A load job, a `TRUNCATE` job or a metadata update failed | Lumi |
| `INTERNAL_ERROR` | An unexpected exception, a run over 30 minutes or an interrupted run | Lumi |

## Alerts

- `LumiBigQueryExportFailure` fires on two or more runs within three hours that failed
  with a code marked *Lumi* above.
- `LumiBigQueryExportStale` fires when a team's tables are more than 30 hours old,
  unless the team's latest run failed on something the team has to fix. The alert names
  the team in the label `lumi_team`, because Nais sets `team` on every series.
- `LumiBigQueryExportSchedulerStopped` fires when no replica has polled for ten minutes
  while the export is enabled.

Search the `lumi-api` logs for `BigQuery export` with the team name. The log lines name
the team, the table, the HTTP status and the BigQuery error reason, and for failed jobs
the job id. They never contain response data. To see the full error of a job, look it up
in Lumi's team project:

```sql
SELECT job_id, creation_time, state, error_result.reason, error_result.message
FROM `region-europe-north1`.INFORMATION_SCHEMA.JOBS_BY_PROJECT
WHERE job_id = 'lumi_export_svarverdier_…'
```

The message can quote values from the rows, so do not copy it into issues or chats.

Typical causes:

1. `EXPORT_JOB_DENIED`: the workload identity or `roles/bigquery.jobUser` is missing
   after a manifest change, or Config Connector has not reconciled the `IAMPolicyMember`
   yet. Check that the `IAMPolicyMember` for `lumi-api` exists in the namespace and is
   ready.
2. `TEAM_PROJECT_UNKNOWN`: Nais API is down or Lumi's token for it does not work. Runs
   are retried with backoff.
3. BigQuery throttling or an outage. The run is retried automatically.
4. A schema change in Lumi that the existing tables cannot take. Columns may only be
   added, as `NULLABLE`. A breaking change needs a new table name, see ADR 0007.

## Requests to delete data at once

Deleting a response in the dashboard queues a run, so the copy follows within a few
minutes when the run succeeds. A team can also choose **Oppdater tabellene nå**.
BigQuery keeps time travel for 48 hours on the dataset, and Google keeps fail-safe data
for seven more days. Copies the team has made in Metabase, notebooks or data stories are
the team's responsibility.

## Emergency stop

To stop all exports without a deploy, hold the export lock from a database session. Every
replica then skips the export until the session ends:

```sql
SELECT pg_advisory_lock(7316244190552);
-- Keep this session open. End it, or run SELECT pg_advisory_unlock(7316244190552), to resume.
```

A run that is already in progress finishes first, and load jobs already sent to BigQuery
complete on Google's side. Stops that teams request in the meantime wait too, and finish
when the lock is released.

To turn the export off for good, set `LUMI_BIGQUERY_EXPORT_ENABLED` to `false` in the
manifest and deploy. The tables in the teams' projects then expire within seven days.
**Stopp eksporten** cannot delete tables while the flag is off, so ask the teams to stop
the export first if the tables must go sooner. Nothing finishes a stop while the flag is
off either, so wait until the query in [Stopping an export](#stopping-an-export) returns
no rows. A stop that is left can be ended by deleting its row; its tables expire on their
own.

To find every table Lumi has written in a team's project, run in that project:

```sql
SELECT table_schema, table_name, option_value
FROM `region-europe-north1`.INFORMATION_SCHEMA.TABLE_OPTIONS
WHERE option_name = 'labels' AND option_value LIKE '%lumi-eksport%'
```

## Metrics

- `lumi_bigquery_export_runs_total{outcome,reason}` counts succeeded and failed runs.
- `lumi_bigquery_export_rows_total{table}` counts rows written per table.
- `lumi_bigquery_export_destination_last_success_timestamp_seconds{lumi_team}` is the
  team's latest successful run, or the latest change of its settings if no run has
  succeeded since. It is read from the database on every poll, so it survives restarts.
  Only teams the export is open for, and that have not stopped it, are reported.
- `lumi_bigquery_export_destination_consecutive_failures{lumi_team}` counts failed runs in
  a row.
- `lumi_bigquery_export_destination_team_action_needed{lumi_team}` is 1 when the team's
  latest run failed on something the team has to fix.
- `lumi_bigquery_export_scheduler_heartbeat_timestamp_seconds` is the latest poll on the
  instance.
- `lumi_bigquery_export_last_success_timestamp_seconds` is the latest successful run on
  the instance.
- `lumi_bigquery_export_enabled` is 1 when the export is on.

## Checking a new environment

Use a dev team with only synthetic responses, no existing export and a dedicated
test dataset. Select all the team's surveys for this exercise. Leave free text off.

1. Deploy to dev and open **Eksporter → BigQuery-eksport** in the dev dashboard.
   Confirm the suggested project matches the team's dev project in Nais.
2. Choose **Opprett et nytt datasett** and **Vis SQL-en**. Check Lumi's service
   account in the script. If it is missing, check the pod's workload identity.
   Run the whole script in the team's dev project. Run it again before
   starting the export. Expect an error at
   `CREATE SCHEMA` and verify that the second run never reaches `GRANT`.
   Return to the same tab, choose **Sjekk tilkoblingen** and check that the
   temporary test table disappears. Leave free text off and choose **Start eksporten**.
3. Confirm that `svarverdier` and `innsendinger` appear with labels and an expiry, that the row
   counts in the dashboard match the tables, and that no `failed` runs were recorded.
   Open **SQL-eksempler**, select one question and run the
   generated query. Include synthetic answers from a complete Oslo week.
   Compare the date in `uke` and the count per value with the table shown
   in Lumi and the expected synthetic counts. The dashboard gets its counts
   from Lumi's question trend, independently of the BigQuery job.
   Check the optional view with the same question ID in a different survey.
   Only rows from the selected app, survey, question and type should appear.
   Use **Vis hele besvarelsen** with a synthetic submission containing a
   rating, text and multiple choices. Check that the order matches the
   submission, the choices appear together and the text is null.
   Under **Innstillinger**, choose **Velg surveyer** and keep one app and
   survey pair. After the next successful refresh, check that both tables
   contain just that pair, even with the same survey ID in another app.
   Add the second pair again and check that the first pair's IDs are stable.
   Use synthetic TEXT answers in both apps. Select free text for one pair.
   Check that saving requires the PVK and reader confirmation. After saving
   and a successful refresh, verify that only that pair has non-null `fritekst`.
   Remove the opt-in without confirming again. After the next successful
   refresh, check that `fritekst` and `maskert` are null in both apps before
   granting any reader access.
4. Grant an approved test reader `roles/bigquery.dataViewer` on `svarverdier` only, with text disabled.
   Check the reader's access before and after
   **Oppdater tabellene nå**. In an isolated dev export, stop the export while a
   load job is running. Confirm that the dashboard shows the stop in progress if
   the job is still pending. After it finishes, verify that the exported tables
   disappear and stay gone on the next poll. Deleting tables removes their grants.
5. Reuse the existing dataset with **Sjekk tilkoblingen**. Start the test
   export again with free text off. Use only synthetic submissions.
   Check the row counts and grant access to the approved test reader again.
   Delete the responses of the test survey in the dev dashboard. After the next
   successful run, confirm that only those rows disappeared and the grant stayed.
   The tables should be empty only if the test survey accounted for every row.

Keep the dev project, run times, aggregate counts and outcomes in the exercise
record. For each pilot team, have an analyst time the steps from opening setup
to verifying the first result. Record where they switched tools or needed help. Do not record response contents or upload session URLs. The local
`RestBigQueryGatewayTest` simulates interrupted requests. It cannot verify
Google Cloud permissions or replace the dev exercise.

## Checking production

Every team can set up an export. Leave `LUMI_BIGQUERY_EXPORT_PILOT_TEAMS` unset.
Opening the page must not start a run.

For a first export, use the team's production project and a dedicated dataset.
Choose **Velg surveyer** and select one survey with a text field. Check that
**Ta med fritekst** is unchecked. Select it to verify that one confirmation
appears and **Start eksporten** is disabled. Uncheck **Ta med fritekst**
before starting the export.
Check both table counts against the dashboard, confirm that only the selected
app and survey appear in `innsendinger` and that `COUNTIF(fritekst IS NOT NULL)`
is zero in `svarverdier`. Keep the old connection until the comparison below
is approved.

## Comparing the two pilot teams' results

Start the two-week comparison only after the dev exercise and approval to enable the
[pilot](../../../../docs/adr/0007-teameid-bigquery-eksport.md#pilot). Keep free text
off. Use the existing reader for the old connection. Do not grant anyone new
access to PostgreSQL for this check.

1. eSyfo shares the [view for the rating question](https://navikt.github.io/lumi/dashboard/bigquery#datamarkedsplassen).
   iSyfo reads that view and its own `svarverdier` table. Each team checks its latest
   successful run and [table timestamps](https://navikt.github.io/lumi/dashboard/bigquery#ferskhet).
   Do not use a failed or stale run. The two teams run separately, so their
   timestamps need not match each other.
2. In [bigquery-pilot.sql](./bigquery-pilot.sql), replace `LUMI_PROSJEKT` with the
   project of the existing connection, and `ESYFO_PROSJEKT` and `ISYFO_PROSJEKT`
   with the projects hosting the view and table. Adjust the dataset names if needed.
   Run it in `europe-north1` after both exports finish each day. Keep the results
   with the pilot team. Small groups must not appear in the published story.
3. Check all three questions. Each source must have a single export timestamp
   from today at or after 01:00 Oslo time. A missing timestamp means the source
   had no matching export rows. Missing results on both sides do not prove agreement.
   Compare `gammel_total` and `ny_total` first. These are weekly counts per question,
   repeated on each value row. Never sum them across values. Compare the counts per
   value next. Divide each by its own question total for shares. For the rating,
   divide the sum of rating times count by the total. Investigate every `ukjent`
   before calculating either.
4. Record the run times, interval and explanations for discrepancies. Check
   `feil_plass` even when `avvik` is zero. It counts values where the old position
   held a different question ID or none. Two swapped answers can cancel out.

The query compares the old positions and new IDs on the same surveys and complete
Oslo days, up to midnight before the run. It excludes the partial day at the
twelve-month boundary. The first and last ISO weeks may still be incomplete.
Compare the Lumi part of the story separately from other sources. When reconciling
with the original totals, also account for other surveys in `bro-frontend` and
older rows missing the `survey_id` column value. The export reads the ID in the
payload first.

The connection reads the database now. A shared cutoff does not reproduce the
export's transaction snapshot. If responses were deleted in between, check again
after the next successful run. Do not attribute the difference to question order
without evidence.

## Retiring the connection

Keep the connection until iSyfo has approved the comparison and moved every
consumer. Check scheduled jobs and saved queries for use of the connection,
including queries for free text. Remove the connection before retiring
`esyfo-analyse` in a separately reviewed migration.

Account for both the default privileges from [V9](../../src/main/resources/db/migration/V9__Create_analysis_user.sql)
and the [repeatable grant](../../src/main/resources/db/migration/R__grant_analysis_privileges.sql).
Check role memberships and dependencies in each environment. Test both an upgrade
and a fresh database, including a second Flyway run. Verify that neither the role
nor its grants return. Revisit the [open questions in ADR 0007](../../../../docs/adr/0007-teameid-bigquery-eksport.md#pilot)
with the results of the comparison.
