package no.nav.lumi.repository

import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import no.nav.lumi.config.DatabaseHolder
import no.nav.lumi.domain.BigQueryExportDestination
import no.nav.lumi.domain.BigQueryExportProblemCode
import no.nav.lumi.domain.BigQueryExportRowCounts
import no.nav.lumi.domain.BigQueryExportRunStatus
import no.nav.lumi.domain.BigQueryExportSourceRow
import no.nav.lumi.domain.BigQuerySurvey
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionManager
import org.slf4j.LoggerFactory
import java.security.SecureRandom
import java.sql.Connection
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.Instant
import javax.sql.DataSource

/**
 * The global export lock, held by this replica. The snapshot runs on the connection that holds the
 * lock, so a run keeps a single connection from the pool for as long as it lasts.
 */
interface BigQueryExportLock {
    /**
     * Reads the team's stored responses inside the retention window from one consistent snapshot.
     * The cutoff is computed once, with the same expression as the retention job, so rows the job
     * has not deleted yet are still left out.
     */
    suspend fun <T> readExportSnapshot(
        team: String,
        retentionMonths: Int,
        selectedSurveys: List<BigQuerySurvey>? = null,
        block: suspend (BigQueryExportSnapshot) -> T,
    ): T
}

/** The team's stored responses for one export run, read from one consistent snapshot. */
interface BigQueryExportSnapshot {
    /** Streams the responses newest first. */
    suspend fun forEachRow(consumer: suspend (BigQueryExportSourceRow) -> Unit)
}

/**
 * Stores one BigQuery export destination per team and reads the team's responses for an export.
 *
 * The table lives in the `bigquery_export` schema. The broad `esyfo-analyse` role cannot read it.
 */
class BigQueryExportRepository(
    private val dataSourceProvider: () -> DataSource = { DatabaseHolder.dataSource },
    private val random: SecureRandom = SecureRandom(),
) {
    suspend fun find(team: String): BigQueryExportDestination? = dbQuery {
        currentJdbcConnection().prepareStatement("$SELECT_DESTINATION WHERE team = ?").use { statement ->
            statement.setString(1, team)
            statement.executeQuery().use { result -> if (result.next()) result.toDestination() else null }
        }
    }

    suspend fun findAll(): List<BigQueryExportDestination> = dbQuery {
        currentJdbcConnection().prepareStatement("$SELECT_DESTINATION ORDER BY team").use { statement ->
            statement.executeQuery().use { result ->
                buildList { while (result.next()) add(result.toDestination()) }
            }
        }
    }

    /**
     * Creates or updates the team's destination. A new destination gets a new pseudonym key and a
     * queued first run. Changing project or dataset counts as a new destination: it gets a new key,
     * the run history is reset, and a run is queued so the new dataset is filled. Changing free text or
     * the survey selection also queues a run. A destination being stopped is returned unchanged.
     */
    suspend fun upsert(
        team: String,
        projectId: String,
        datasetId: String,
        freeTextSurveys: List<BigQuerySurvey>,
        actor: String,
        now: Instant,
        selectedSurveys: List<BigQuerySurvey>? = null,
    ): BigQueryExportDestination = dbQuery {
        val key = ByteArray(PSEUDONYM_KEY_BYTES).also(random::nextBytes)
        currentJdbcConnection().prepareStatement(
            """
                INSERT INTO bigquery_export.destinations AS d
                    (team, project_id, dataset_id, free_text_surveys, pseudonym_key,
                     created_by, created_at, updated_by, updated_at, run_requested_at, selected_surveys)
                VALUES (?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?::jsonb)
                ON CONFLICT (team) DO UPDATE SET ${changesFrom("EXCLUDED")}
                WHERE d.stop_requested_at IS NULL
            """.trimIndent(),
        ).use { statement ->
            val timestamp = Timestamp.from(now)
            statement.setString(1, team)
            statement.setString(2, projectId)
            statement.setString(3, datasetId)
            statement.setString(4, json.encodeToString(freeTextSurveys))
            statement.setBytes(5, key)
            statement.setString(6, actor)
            statement.setTimestamp(7, timestamp)
            statement.setString(8, actor)
            statement.setTimestamp(9, timestamp)
            statement.setTimestamp(10, timestamp)
            statement.setString(11, selectedSurveys?.let { json.encodeToString(it) })
            statement.executeUpdate()
        }
        currentJdbcConnection().prepareStatement("$SELECT_DESTINATION WHERE team = ?").use { statement ->
            statement.setString(1, team)
            statement.executeQuery().use { result ->
                check(result.next()) { "Destination disappeared after upsert" }
                result.toDestination()
            }
        }
    }

    /**
     * Changes an existing destination the way [upsert] does, but never creates one. Returns null
     * when the team has no destination, or is stopping it.
     */
    suspend fun update(
        team: String,
        projectId: String,
        datasetId: String,
        freeTextSurveys: List<BigQuerySurvey>,
        actor: String,
        now: Instant,
        selectedSurveys: List<BigQuerySurvey>? = null,
    ): BigQueryExportDestination? = dbQuery {
        val key = ByteArray(PSEUDONYM_KEY_BYTES).also(random::nextBytes)
        val updated = currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations AS d SET ${changesFrom("n")}
                FROM (
                    SELECT ?::varchar AS project_id, ?::varchar AS dataset_id, ?::jsonb AS free_text_surveys,
                           ?::bytea AS pseudonym_key, ?::varchar AS updated_by, ?::timestamptz AS updated_at,
                           ?::timestamptz AS run_requested_at, ?::jsonb AS selected_surveys
                ) AS n
                WHERE d.team = ? AND d.stop_requested_at IS NULL
            """.trimIndent(),
        ).use { statement ->
            val timestamp = Timestamp.from(now)
            statement.setString(1, projectId)
            statement.setString(2, datasetId)
            statement.setString(3, json.encodeToString(freeTextSurveys))
            statement.setBytes(4, key)
            statement.setString(5, actor)
            statement.setTimestamp(6, timestamp)
            statement.setTimestamp(7, timestamp)
            statement.setString(8, selectedSurveys?.let { json.encodeToString(it) })
            statement.setString(9, team)
            statement.executeUpdate() == 1
        }
        if (!updated) return@dbQuery null
        currentJdbcConnection().prepareStatement("$SELECT_DESTINATION WHERE team = ?").use { statement ->
            statement.setString(1, team)
            statement.executeQuery().use { result -> if (result.next()) result.toDestination() else null }
        }
    }

    /** Queues a run unless one is already queued. Returns false when the team has no destination. */
    suspend fun requestRun(team: String, now: Instant): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            "UPDATE bigquery_export.destinations SET run_requested_at = COALESCE(run_requested_at, ?) " +
                "WHERE team = ? AND stop_requested_at IS NULL",
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(now))
            statement.setString(2, team)
            statement.executeUpdate() == 1
        }
    }

    /** Deletes the destination. With [onlyIfStopping], only when the team has stopped the export. */
    suspend fun delete(team: String, onlyIfStopping: Boolean = false): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            "DELETE FROM bigquery_export.destinations WHERE team = ?" +
                if (onlyIfStopping) " AND stop_requested_at IS NOT NULL" else "",
        ).use { statement ->
            statement.setString(1, team)
            statement.executeUpdate() == 1
        }
    }

    /**
     * Marks a run as started and returns the destination as it is now, so the run uses the latest
     * settings. A request made after [startedAt] stays queued for the next run. Returns null when
     * the team has stopped the export. The start is also stored per team, where moving or stopping
     * the export does not reset it.
     */
    suspend fun markStarted(team: String, startedAt: Instant): BigQueryExportDestination? = dbQuery {
        val started = currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations SET
                    last_run_status = 'RUNNING',
                    last_run_started_at = ?,
                    last_run_finished_at = NULL,
                    last_run_error_code = NULL,
                    run_requested_at = CASE WHEN run_requested_at <= ? THEN NULL ELSE run_requested_at END
                WHERE team = ? AND stop_requested_at IS NULL
                RETURNING $DESTINATION_COLUMNS
            """.trimIndent(),
        ).use { statement ->
            val timestamp = Timestamp.from(startedAt)
            statement.setTimestamp(1, timestamp)
            statement.setTimestamp(2, timestamp)
            statement.setString(3, team)
            statement.executeQuery().use { result -> if (result.next()) result.toDestination() else null }
        } ?: return@dbQuery null
        currentJdbcConnection().prepareStatement(
            """
                INSERT INTO bigquery_export.team_runs (team, last_run_started_at) VALUES (?, ?)
                ON CONFLICT (team) DO UPDATE SET
                    last_run_started_at = GREATEST(bigquery_export.team_runs.last_run_started_at, EXCLUDED.last_run_started_at)
            """.trimIndent(),
        ).use { statement ->
            statement.setString(1, team)
            statement.setTimestamp(2, Timestamp.from(startedAt))
            statement.executeUpdate()
        }
        started.copy(teamLastRunStartedAt = listOfNotNull(started.teamLastRunStartedAt, startedAt).max())
    }

    /**
     * Marks the export as stopping. Nothing more runs or can be requested, and the scheduler
     * removes the tables and the row under the export lock. Returns false when there is no export.
     */
    suspend fun markStopping(team: String, now: Instant): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations
                SET stop_requested_at = COALESCE(stop_requested_at, ?), run_requested_at = NULL
                WHERE team = ?
            """.trimIndent(),
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(now))
            statement.setString(2, team)
            statement.executeUpdate() == 1
        }
    }

    /** Remembers that a stop could not finish yet, so the next attempt waits a little. */
    suspend fun markStopAttemptFailed(team: String, now: Instant): Unit = dbQuery {
        currentJdbcConnection().prepareStatement(
            "UPDATE bigquery_export.destinations SET stop_attempted_at = ? WHERE team = ? AND stop_requested_at IS NOT NULL",
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(now))
            statement.setString(2, team)
            statement.executeUpdate()
        }
    }

    suspend fun markSucceeded(
        team: String,
        startedAt: Instant,
        finishedAt: Instant,
        rows: BigQueryExportRowCounts,
    ): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations SET
                    last_run_status = 'SUCCEEDED',
                    last_run_finished_at = ?,
                    last_run_error_code = NULL,
                    consecutive_failures = 0,
                    last_success_at = ?,
                    last_success_rows = ?::jsonb
                WHERE team = ? AND last_run_started_at = ?
            """.trimIndent(),
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(finishedAt))
            statement.setTimestamp(2, Timestamp.from(startedAt))
            statement.setString(3, json.encodeToString(BigQueryExportRowCounts.serializer(), rows))
            statement.setString(4, team)
            statement.setTimestamp(5, Timestamp.from(startedAt))
            statement.executeUpdate() == 1
        }
    }

    suspend fun markFailed(
        team: String,
        startedAt: Instant,
        finishedAt: Instant,
        code: BigQueryExportProblemCode,
    ): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations SET
                    last_run_status = 'FAILED',
                    last_run_finished_at = ?,
                    last_run_error_code = ?,
                    consecutive_failures = consecutive_failures + 1
                WHERE team = ? AND last_run_started_at = ?
            """.trimIndent(),
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(finishedAt))
            statement.setString(2, code.name)
            statement.setString(3, team)
            statement.setTimestamp(4, Timestamp.from(startedAt))
            statement.executeUpdate() == 1
        }
    }

    /**
     * Remembers a job that may replace a table, before Lumi starts it. Returns false when the team
     * has no export, and the job must then not be started.
     */
    suspend fun addPendingJob(team: String, jobId: String): Boolean = dbQuery {
        currentJdbcConnection().prepareStatement(
            """
                UPDATE bigquery_export.destinations
                SET pending_job_ids = array_append(array_remove(pending_job_ids, ?), ?)
                WHERE team = ?
            """.trimIndent(),
        ).use { statement ->
            statement.setString(1, jobId)
            statement.setString(2, jobId)
            statement.setString(3, team)
            statement.executeUpdate() == 1
        }
    }

    /** Forgets a job Lumi has seen finish, or that BigQuery never started. */
    suspend fun removePendingJob(team: String, jobId: String): Unit = dbQuery {
        currentJdbcConnection().prepareStatement(
            "UPDATE bigquery_export.destinations SET pending_job_ids = array_remove(pending_job_ids, ?) WHERE team = ?",
        ).use { statement ->
            statement.setString(1, jobId)
            statement.setString(2, team)
            statement.executeUpdate()
        }
    }

    /**
     * Runs [block] while holding the global export lock, so only one replica exports at a time.
     * Returns null without running [block] when another replica holds the lock.
     */
    suspend fun <T> withExportLock(block: suspend (BigQueryExportLock) -> T): T? = withContext(Dispatchers.IO) {
        val dataSource = dataSourceProvider()
        dataSource.connection.use { connection ->
            connection.autoCommit = true
            val acquired = connection.prepareStatement("SELECT pg_try_advisory_lock(?)").use { statement ->
                statement.setLong(1, EXPORT_LOCK_ID)
                statement.executeQuery().use { result -> result.next() && result.getBoolean(1) }
            }
            if (!acquired) return@withContext null
            try {
                block(
                    object : BigQueryExportLock {
                        override suspend fun <T> readExportSnapshot(
                            team: String,
                            retentionMonths: Int,
                            selectedSurveys: List<BigQuerySurvey>?,
                            block: suspend (BigQueryExportSnapshot) -> T,
                        ): T = connection.readExportSnapshot(team, retentionMonths, selectedSurveys, block)
                    },
                )
            } finally {
                val released = runCatching {
                    connection.prepareStatement("SELECT pg_advisory_unlock(?)").use { statement ->
                        statement.setLong(1, EXPORT_LOCK_ID)
                        statement.executeQuery().use { result -> result.next() && result.getBoolean(1) }
                    }
                }.getOrDefault(false)
                if (!released) {
                    // A pooled connection that still holds the lock would block every later export.
                    log.warn("Could not release the BigQuery export lock; evicting the connection")
                    (dataSource as? HikariDataSource)?.evictConnection(connection)
                }
            }
        }
    }

    /**
     * Reads in a read-only REPEATABLE READ transaction on the lock's connection. The advisory lock is
     * held by the session, so it stays when the transaction is rolled back.
     */
    private suspend fun <T> Connection.readExportSnapshot(
        team: String,
        retentionMonths: Int,
        selectedSurveys: List<BigQuerySurvey>?,
        block: suspend (BigQueryExportSnapshot) -> T,
    ): T {
        val connection = this
        connection.autoCommit = false
        connection.transactionIsolation = Connection.TRANSACTION_REPEATABLE_READ
        connection.isReadOnly = true
        try {
            val cutoff = Timestamp.from(connection.retentionCutoff(retentionMonths))
            return block(
                object : BigQueryExportSnapshot {
                    override suspend fun forEachRow(consumer: suspend (BigQueryExportSourceRow) -> Unit) {
                        connection.prepareStatement(sourceRowsSql(selectedSurveys != null)).use { statement ->
                            statement.fetchSize = SOURCE_FETCH_SIZE
                            statement.queryTimeout = QUERY_TIMEOUT_SECONDS
                            statement.setString(1, team)
                            statement.setString(2, team)
                            statement.setTimestamp(3, cutoff)
                            if (selectedSurveys != null) statement.setString(4, json.encodeToString(selectedSurveys))
                            statement.executeQuery().use { result ->
                                while (result.next()) {
                                    consumer(
                                        BigQueryExportSourceRow(
                                            feedbackId = result.getString("id"),
                                            receivedAt = result.getTimestamp("opprettet").toInstant(),
                                            app = result.getString("app"),
                                            surveyId = result.getString("survey_id"),
                                            definitionHash = result.getString("definition_hash"),
                                            surveyArchived = result.getBoolean("survey_archived"),
                                            feedbackJson = result.getString("feedback_json"),
                                            questionIds = result.getArray("question_ids")?.let {
                                                (it.array as Array<*>).map { id -> id as? String }
                                            }.orEmpty(),
                                        ),
                                    )
                                }
                            }
                        }
                    }
                },
            )
        } finally {
            connection.rollback()
            connection.isReadOnly = false
            connection.transactionIsolation = Connection.TRANSACTION_READ_COMMITTED
            connection.autoCommit = true
        }
    }

    private fun Connection.retentionCutoff(retentionMonths: Int): Instant =
        prepareStatement(
            """
                SELECT (
                    clock_timestamp() AT TIME ZONE 'UTC' - make_interval(months => ?)
                ) AT TIME ZONE 'UTC' AS cutoff
            """.trimIndent(),
        ).use { statement ->
            statement.setInt(1, retentionMonths)
            statement.executeQuery().use { result ->
                check(result.next()) { "Retention cutoff query returned no result" }
                result.getTimestamp("cutoff").toInstant()
            }
        }

    private fun ResultSet.toDestination(): BigQueryExportDestination = BigQueryExportDestination(
        team = getString("team"),
        projectId = getString("project_id"),
        datasetId = getString("dataset_id"),
        freeTextSurveys = json.decodeFromString<List<BigQuerySurvey>>(getString("free_text_surveys")),
        selectedSurveys = getString("selected_surveys")?.let { json.decodeFromString<List<BigQuerySurvey>>(it) },
        pseudonymKey = getBytes("pseudonym_key"),
        createdAt = getTimestamp("created_at").toInstant(),
        updatedAt = getTimestamp("updated_at").toInstant(),
        runRequestedAt = getTimestamp("run_requested_at")?.toInstant(),
        lastRunStartedAt = getTimestamp("last_run_started_at")?.toInstant(),
        lastRunFinishedAt = getTimestamp("last_run_finished_at")?.toInstant(),
        lastRunStatus = getString("last_run_status")?.let(BigQueryExportRunStatus::valueOf),
        lastRunErrorCode = getString("last_run_error_code")?.let { code ->
            BigQueryExportProblemCode.entries.firstOrNull { it.name == code } ?: BigQueryExportProblemCode.INTERNAL_ERROR
        },
        consecutiveFailures = getInt("consecutive_failures"),
        lastSuccessAt = getTimestamp("last_success_at")?.toInstant(),
        lastSuccessRows = getString("last_success_rows")?.let {
            json.decodeFromString(BigQueryExportRowCounts.serializer(), it)
        },
        pendingJobIds = getArray("pending_job_ids")?.let { (it.array as Array<*>).map { id -> id.toString() } }.orEmpty(),
        stopRequestedAt = getTimestamp("stop_requested_at")?.toInstant(),
        stopAttemptedAt = getTimestamp("stop_attempted_at")?.toInstant(),
        teamLastRunStartedAt = getTimestamp("team_last_run_started_at")?.toInstant(),
    ).let { destination ->
        // A replica running the old code may have consumed the migration's request during rollout.
        if (destination.runRequestedAt == null && destination.stopRequestedAt == null &&
            destination.lastRunStatus == BigQueryExportRunStatus.SUCCEEDED && destination.lastSuccessRows?.formatVersion == 1
        ) {
            destination.copy(runRequestedAt = destination.lastSuccessAt)
        } else {
            destination
        }
    }

    private fun currentJdbcConnection(): Connection =
        TransactionManager.current().connection.connection as Connection

    companion object {
        const val PSEUDONYM_KEY_BYTES = 32
        const val EXPORT_LOCK_ID = 7_316_244_190_552L
        private const val SOURCE_FETCH_SIZE = 500

        /** The export's own deadline cannot stop a blocking query, so the database does. */
        private const val QUERY_TIMEOUT_SECONDS = 300
        private val log = LoggerFactory.getLogger(BigQueryExportRepository::class.java)
        private val json = Json { ignoreUnknownKeys = true }

        /**
         * The changes to an existing destination `d`, with the new values in [new]. Pointing the
         * export at another project or dataset counts as a new destination.
         */
        private fun changesFrom(new: String): String {
            val moved = "(d.project_id <> $new.project_id OR d.dataset_id <> $new.dataset_id)"
            // Clearing the run start invalidates a late result for the old selection. The last
            // successful snapshot and key still belong to this dataset until the next export.
            val changed = "($moved OR d.free_text_surveys <> $new.free_text_surveys " +
                "OR d.selected_surveys IS DISTINCT FROM $new.selected_surveys)"
            return """
                project_id = $new.project_id,
                dataset_id = $new.dataset_id,
                free_text_surveys = $new.free_text_surveys,
                selected_surveys = $new.selected_surveys,
                updated_by = $new.updated_by,
                updated_at = $new.updated_at,
                pseudonym_key = CASE WHEN $moved THEN $new.pseudonym_key ELSE d.pseudonym_key END,
                last_run_started_at = CASE WHEN $changed THEN NULL ELSE d.last_run_started_at END,
                last_run_finished_at = CASE WHEN $changed THEN NULL ELSE d.last_run_finished_at END,
                last_run_status = CASE WHEN $changed THEN NULL ELSE d.last_run_status END,
                last_run_error_code = CASE WHEN $changed THEN NULL ELSE d.last_run_error_code END,
                consecutive_failures = CASE WHEN $changed THEN 0 ELSE d.consecutive_failures END,
                last_success_at = CASE WHEN $moved THEN NULL ELSE d.last_success_at END,
                last_success_rows = CASE WHEN $moved THEN NULL ELSE d.last_success_rows END,
                run_requested_at = CASE
                    WHEN $changed THEN COALESCE(d.run_requested_at, $new.run_requested_at)
                    ELSE d.run_requested_at
                END
            """.trimIndent()
        }

        private const val DESTINATION_COLUMNS =
            "team, project_id, dataset_id, free_text_surveys, pseudonym_key, created_at, updated_at, " +
                "run_requested_at, last_run_started_at, last_run_finished_at, last_run_status, " +
                "last_run_error_code, consecutive_failures, last_success_at, last_success_rows::text AS last_success_rows, " +
                "pending_job_ids, stop_requested_at, stop_attempted_at, selected_surveys::text AS selected_surveys, " +
                "(SELECT r.last_run_started_at FROM bigquery_export.team_runs r WHERE r.team = destinations.team) " +
                "AS team_last_run_started_at"

        private const val SELECT_DESTINATION = "SELECT $DESTINATION_COLUMNS FROM bigquery_export.destinations"

        private const val SURVEY_ID = "COALESCE(NULLIF(f.feedback_json ->> 'surveyId', ''), f.survey_id)"
        private const val SELECTED_SURVEYS = """
              AND (f.app, $SURVEY_ID) IN (
                  SELECT app, "surveyId" FROM jsonb_to_recordset(?::jsonb) AS s(app text, "surveyId" text)
              )
        """

        // Extract just the ordered IDs once per flow. Never infer question order from a newer survey version.
        private fun sourceRowsSql(filterSurveys: Boolean) = """
            WITH question_order AS MATERIALIZED (
                SELECT team, app, survey_id, definition_hash, flow_hash,
                       ARRAY(
                           SELECT field ->> 'fieldId'
                           FROM jsonb_array_elements(flow_definition -> 'fields') WITH ORDINALITY AS q(field, pos)
                           ORDER BY pos
                       ) AS question_ids
                FROM analysis_control.analysis_source_contracts
                WHERE team = ?
                  AND flow_definition ->> 'schemaVersion' = '1'
                  AND jsonb_typeof(flow_definition -> 'fields') = 'array'
            )
            SELECT f.id,
                   f.opprettet,
                   f.app,
                   $SURVEY_ID AS survey_id,
                   f.definition_hash,
                   qo.question_ids,
                   (sm.archived_at IS NOT NULL) AS survey_archived,
                   f.feedback_json::text AS feedback_json
            FROM feedback f
            LEFT JOIN survey_metadata sm
                   ON sm.team = f.team AND sm.survey_id = $SURVEY_ID
            LEFT JOIN question_order qo
                   ON qo.team = f.team AND qo.app = f.app
                  AND qo.survey_id = f.survey_id AND qo.survey_id = $SURVEY_ID
                  AND qo.definition_hash = f.definition_hash AND qo.flow_hash = f.flow_hash
            WHERE f.team = ?
              AND f.opprettet >= ?
              ${if (filterSurveys) SELECTED_SURVEYS else ""}
            ORDER BY f.opprettet DESC, f.id DESC
        """.trimIndent()
    }
}
