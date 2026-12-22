package no.nav.lumi.repository

import com.zaxxer.hikari.HikariDataSource
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import no.nav.lumi.TestDatabase
import no.nav.lumi.domain.BigQueryExportProblemCode
import no.nav.lumi.domain.BigQueryExportRowCounts
import no.nav.lumi.domain.BigQueryExportRunStatus
import no.nav.lumi.domain.BigQueryExportSourceRow
import no.nav.lumi.domain.BigQuerySurvey
import no.nav.lumi.insertTestFeedbackWithJson
import java.sql.SQLException
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

class BigQueryExportRepositoryTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }
    beforeTest { TestDatabase.clearAllData() }

    val repository = BigQueryExportRepository(dataSourceProvider = { TestDatabase.dataSource })
    val now = Instant.parse("2026-10-20T10:00:00Z")
    val withFreeText = listOf(BigQuerySurvey("web", "s1"))

    test("the legacy analysis role and PUBLIC cannot read the export schema") {
        TestDatabase.dataSource.connection.use { connection ->
            listOf("bigquery_export.destinations", "bigquery_export.team_runs").forEach { table ->
                connection.prepareStatement(
                    """
                        SELECT has_schema_privilege('esyfo-analyse', 'bigquery_export', 'USAGE'),
                               has_table_privilege('esyfo-analyse', ?, 'SELECT'),
                               EXISTS (
                                   SELECT 1 FROM pg_class c, aclexplode(c.relacl) acl
                                   WHERE c.oid = ?::regclass AND acl.grantee = 0
                               ),
                               EXISTS (
                                   SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) acl
                                   WHERE n.nspname = 'bigquery_export' AND acl.grantee = 0
                               )
                    """.trimIndent(),
                ).use { statement ->
                    statement.setString(1, table)
                    statement.setString(2, table)
                    statement.executeQuery().use { result ->
                        result.next() shouldBe true
                        result.getBoolean(1) shouldBe false
                        result.getBoolean(2) shouldBe false
                        result.getBoolean(3) shouldBe false
                        result.getBoolean(4) shouldBe false
                    }
                }
            }
        }
    }

    test("the database rejects invalid project ids, dataset ids and key lengths") {
        TestDatabase.dataSource.connection.use { connection ->
            listOf(
                "('team-a', 'Bad_Project', 'lumi', decode(repeat('00', 32), 'hex'))",
                "('team-a', 'team-a-prod-1234', 'lumi-dataset', decode(repeat('00', 32), 'hex'))",
                "('team-a', 'team-a-prod-1234', 'lumi', decode('00', 'hex'))",
            ).forEach { values ->
                shouldThrow<SQLException> {
                    connection.createStatement().use { statement ->
                        statement.execute(
                            "INSERT INTO bigquery_export.destinations (team, project_id, dataset_id, pseudonym_key, created_by, updated_by) " +
                                "SELECT v.*, 'A123456', 'A123456' FROM (VALUES $values) AS v",
                        )
                    }
                }
                connection.rollback()
            }
        }
    }

    test("creates a destination with a random key and a queued first run") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()

        created.pseudonymKey.size shouldBe 32
        created.runRequestedAt shouldBe now
        created.lastRunStatus.shouldBeNull()

        val other = repository.create("team-b", "team-b-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        other.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe false
    }

    test("keeps the key when settings change and only queues a run when something changed") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        repository.markStarted("team-a", now.plusSeconds(1)).shouldNotBeNull()
        repository.markSucceeded("team-a", now.plusSeconds(1), now.plusSeconds(2), BigQueryExportRowCounts(3, 1, formatVersion = 2))

        val unchanged = repository.update(created, "team-a-prod-1234", "lumi", emptyList(), "B234567", now.plusSeconds(10)).shouldNotBeNull()
        unchanged.runRequestedAt.shouldBeNull()
        unchanged.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true

        val withText = repository.update(unchanged, "team-a-prod-1234", "lumi", withFreeText, "B234567", now.plusSeconds(20)).shouldNotBeNull()
        withText.freeTextSurveys shouldBe withFreeText
        withText.runRequestedAt shouldBe now.plusSeconds(20)
        withText.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true
    }

    test("a legacy replica cannot opt into text alongside answers or consume the format upgrade request") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)
        repository.markStarted("team-a", now)
        TestDatabase.dataSource.connection.use { connection ->
            for (field in listOf("include_free_text", "include_free_text_in_answers")) {
                shouldThrow<SQLException> {
                    connection.createStatement().use {
                        it.execute("UPDATE bigquery_export.destinations SET $field = TRUE WHERE team = 'team-a'")
                    }
                }
                connection.rollback()
            }
        }
        repository.markSucceeded("team-a", now, now.plusSeconds(2), BigQueryExportRowCounts(3, 1, 1))
        val legacy = repository.findAll().single()
        legacy.freeTextSurveys shouldBe emptyList()
        legacy.runRequestedAt.shouldNotBeNull()
        legacy.lastSuccessRows.shouldNotBeNull().formatVersion shouldBe 1
        repository.markStopping("team-a", now.plusSeconds(10))
        repository.find("team-a").shouldNotBeNull().runRequestedAt.shouldBeNull()
    }

    test("queues only changes in survey selection and keeps the same key when switching back to all") {
        val selected = listOf(BigQuerySurvey("web", "s1"), BigQuerySurvey("app", "s2"))
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now, selected).shouldNotBeNull()
        created.selectedSurveys shouldBe selected
        repository.markStarted("team-a", now).shouldNotBeNull().selectedSurveys shouldBe selected
        val unchanged = repository.update(created, "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(1), selected)
            .shouldNotBeNull()
        unchanged.runRequestedAt.shouldBeNull()
        unchanged.lastRunStartedAt shouldBe now

        val subset = selected.take(1)
        val restricted = repository.update(unchanged, "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(2), subset).shouldNotBeNull()
        restricted.selectedSurveys shouldBe subset
        restricted.runRequestedAt shouldBe now.plusSeconds(2)
        restricted.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true
        restricted.lastRunStartedAt.shouldBeNull()
        repository.markSucceeded("team-a", now, now.plusSeconds(3), BigQueryExportRowCounts(5, 2, formatVersion = 2)) shouldBe false
        repository.markStarted("team-a", now.plusSeconds(3))
        val all = repository.update(restricted, "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(4)).shouldNotBeNull()
        all.selectedSurveys.shouldBeNull()
        all.runRequestedAt shouldBe now.plusSeconds(4)
        all.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true
    }

    test("changing only the free text pairs queues a fresh run even if the number of pairs is unchanged") {
        val selected = withFreeText + BigQuerySurvey("mobile", "s1")
        val first = repository.create("team-a", "team-a-prod-1234", "lumi", withFreeText, "A123456", now, selected).shouldNotBeNull()
        repository.markStarted("team-a", now).shouldNotBeNull().freeTextSurveys shouldBe withFreeText
        val second = selected.takeLast(1)
        val changed = repository.update(first, "team-a-prod-1234", "lumi", second, "A123456", now.plusSeconds(1), selected)
            .shouldNotBeNull()
        changed.freeTextSurveys shouldBe second
        changed.selectedSurveys shouldBe selected
        changed.runRequestedAt shouldBe now.plusSeconds(1)
        changed.pseudonymKey.contentEquals(first.pseudonymKey) shouldBe true
        repository.markSucceeded("team-a", now, now.plusSeconds(2), BigQueryExportRowCounts(2, 1, 1, 2)) shouldBe false
        repository.markStarted("team-a", now.plusSeconds(3)).shouldNotBeNull().freeTextSurveys shouldBe second
        val same = repository.update(changed, "team-a-prod-1234", "lumi", second, "A123456", now.plusSeconds(4), selected).shouldNotBeNull()
        same.runRequestedAt.shouldBeNull()
        same.lastRunStatus shouldBe BigQueryExportRunStatus.RUNNING
    }

    test("a stale save cannot restore revoked text, even when both changes have the same timestamp") {
        val project = "team-a-prod-1234"
        val before = repository.create("team-a", project, "lumi", withFreeText, "A123456", now).shouldNotBeNull()
        val revoked = repository.update(before, project, "lumi", emptyList(), "B234567", now).shouldNotBeNull()

        repository.update(before, project, "lumi", withFreeText, "A123456", now).shouldBeNull()
        repository.create("team-a", project, "lumi", withFreeText, "A123456", now).shouldBeNull()
        repository.find("team-a") shouldBe revoked
    }

    test("a change in text consent invalidates old runs but keeps the last snapshot and pending jobs") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", withFreeText, "A123456", now).shouldNotBeNull()
        val previous = BigQueryExportRowCounts(3, 1, 1, formatVersion = 2)
        repository.markStarted("team-a", now)
        repository.markSucceeded("team-a", now, now.plusSeconds(1), previous) shouldBe true
        val failed = now.plusSeconds(2)
        repository.markStarted("team-a", failed)
        repository.addPendingJob("team-a", "lumi_export_svarverdier_1") shouldBe true
        repository.markFailed("team-a", failed, now.plusSeconds(3), BigQueryExportProblemCode.LOAD_FAILED) shouldBe true

        val changed = repository.update(created, "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(4)).shouldNotBeNull()
        changed.lastRunStartedAt.shouldBeNull()
        changed.lastRunFinishedAt.shouldBeNull()
        changed.lastRunStatus.shouldBeNull()
        changed.lastRunErrorCode.shouldBeNull()
        changed.consecutiveFailures shouldBe 0
        changed.runRequestedAt shouldBe now.plusSeconds(4)
        changed.teamLastRunStartedAt shouldBe failed
        changed.lastSuccessAt shouldBe now
        changed.lastSuccessRows shouldBe previous
        changed.pendingJobIds shouldContainExactly listOf("lumi_export_svarverdier_1")
        changed.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true
        repository.markFailed("team-a", failed, now.plusSeconds(5), BigQueryExportProblemCode.LOAD_FAILED) shouldBe false
    }

    test("moving to another dataset gives a new key and a fresh run history") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        repository.markStarted("team-a", now.plusSeconds(1)).shouldNotBeNull()
        repository.markSucceeded("team-a", now.plusSeconds(1), now.plusSeconds(2), BigQueryExportRowCounts(3, 1, formatVersion = 2))

        val moved = repository.update(created, "team-a-prod-1234", "lumi_ny", emptyList(), "A123456", now.plusSeconds(10)).shouldNotBeNull()

        moved.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe false
        moved.lastSuccessAt.shouldBeNull()
        moved.lastRunStatus.shouldBeNull()
        moved.lastRunStartedAt.shouldBeNull()
        moved.consecutiveFailures shouldBe 0
        moved.runRequestedAt shouldBe now.plusSeconds(10)
        // A run that started before the move can no longer mark the new destination as done.
        repository.markSucceeded("team-a", now.plusSeconds(1), now.plusSeconds(11), BigQueryExportRowCounts(1, 1)) shouldBe false
    }

    test("tracks a run from start to success and from start to failure") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)
        val started = now.plusSeconds(5)
        repository.markStarted("team-a", started).shouldNotBeNull().let {
            it.lastRunStatus shouldBe BigQueryExportRunStatus.RUNNING
            it.lastRunStartedAt shouldBe started
            it.runRequestedAt.shouldBeNull()
        }
        repository.markStarted("team-b", started).shouldBeNull()

        repository.markSucceeded("team-a", started, started.plusSeconds(9), BigQueryExportRowCounts(10, 4, 2, formatVersion = 2)) shouldBe true
        repository.find("team-a").shouldNotBeNull().let {
            it.lastRunStatus shouldBe BigQueryExportRunStatus.SUCCEEDED
            it.lastSuccessAt shouldBe started
            it.lastSuccessRows shouldBe BigQueryExportRowCounts(10, 4, 2, formatVersion = 2)
            it.consecutiveFailures shouldBe 0
        }

        val second = started.plusSeconds(60)
        repository.markStarted("team-a", second)
        repository.markFailed("team-a", second, second.plusSeconds(1), BigQueryExportProblemCode.TABLE_WRITE_DENIED) shouldBe true
        repository.find("team-a").shouldNotBeNull().let {
            it.lastRunStatus shouldBe BigQueryExportRunStatus.FAILED
            it.lastRunErrorCode shouldBe BigQueryExportProblemCode.TABLE_WRITE_DENIED
            it.consecutiveFailures shouldBe 1
            it.lastSuccessAt shouldBe started
        }
    }

    test("a request made during a run stays queued, and an old run cannot overwrite a newer one") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)
        val started = now.plusSeconds(5)
        repository.markStarted("team-a", started)
        repository.requestRun("team-a", started.plusSeconds(1)) shouldBe true
        repository.find("team-a").shouldNotBeNull().runRequestedAt shouldBe started.plusSeconds(1)

        repository.markSucceeded("team-a", started.minusSeconds(100), started.plusSeconds(2), BigQueryExportRowCounts(1, 1)) shouldBe false
    }

    test("remembers jobs that may still replace a table until they are removed") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)

        // Without an export there is nowhere to remember a job, so it must not be started.
        repository.addPendingJob("team-b", "lumi_export_svar_1") shouldBe false
        repository.addPendingJob("team-a", "lumi_export_svar_1") shouldBe true
        repository.addPendingJob("team-a", "lumi_truncate_innsendinger_2")
        repository.addPendingJob("team-a", "lumi_export_svar_1")
        repository.markStarted("team-a", now.plusSeconds(1)).shouldNotBeNull().pendingJobIds shouldContainExactly
            listOf("lumi_truncate_innsendinger_2", "lumi_export_svar_1")

        repository.removePendingJob("team-a", "lumi_export_svar_1")
        repository.find("team-a").shouldNotBeNull().pendingJobIds shouldContainExactly listOf("lumi_truncate_innsendinger_2")
    }

    test("update never creates or revives a destination") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        repository.markStarted("team-a", now.plusSeconds(1)).shouldNotBeNull()

        val changed = repository.update(created, "team-a-prod-1234", "lumi", withFreeText, "B234567", now.plusSeconds(10)).shouldNotBeNull().also {
            it.freeTextSurveys shouldBe withFreeText
            it.runRequestedAt shouldBe now.plusSeconds(10)
            it.lastRunStartedAt.shouldBeNull()
            it.teamLastRunStartedAt shouldBe now.plusSeconds(1)
            it.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe true
        }
        val moved = repository.update(changed, "team-a-prod-1234", "lumi_ny", withFreeText, "B234567", now.plusSeconds(20)).shouldNotBeNull().also {
            it.datasetId shouldBe "lumi_ny"
            it.lastRunStartedAt.shouldBeNull()
            it.pseudonymKey.contentEquals(created.pseudonymKey) shouldBe false
        }

        repository.update(created.copy(team = "team-b"), "team-b-prod-1234", "lumi", emptyList(), "A123456", now).shouldBeNull()
        repository.find("team-b").shouldBeNull()
        repository.markStopping("team-a", now.plusSeconds(30)) shouldBe true
        repository.update(moved, "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(40)).shouldBeNull()
        repository.find("team-a").shouldNotBeNull().datasetId shouldBe "lumi_ny"
    }

    test("a destination that is not stopping is only deleted when asked to directly") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)

        repository.delete("team-a", onlyIfStopping = true) shouldBe false
        repository.markStopping("team-a", now) shouldBe true
        repository.delete("team-a", onlyIfStopping = true) shouldBe true
        repository.find("team-a").shouldBeNull()
    }

    test("a stopping export queues and starts nothing, and keeps its settings until it is deleted") {
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now)
        repository.markStopping("team-a", now.plusSeconds(1)) shouldBe true
        repository.markStopping("team-a", now.plusSeconds(2)) shouldBe true
        repository.markStopping("team-b", now) shouldBe false

        val stopping = repository.find("team-a").shouldNotBeNull()
        stopping.stopRequestedAt shouldBe now.plusSeconds(1)
        stopping.runRequestedAt.shouldBeNull()
        repository.requestRun("team-a", now.plusSeconds(3)) shouldBe false
        repository.markStarted("team-a", now.plusSeconds(3)).shouldBeNull()
        // An overlapping setup cannot replace the stopping export.
        repository.create("team-a", "team-a-prod-1234", "lumi_ny", withFreeText, "B234567", now.plusSeconds(4)).shouldBeNull()
        repository.find("team-a") shouldBe stopping

        repository.markStopAttemptFailed("team-a", now.plusSeconds(5))
        repository.find("team-a").shouldNotBeNull().stopAttemptedAt shouldBe now.plusSeconds(5)
        repository.delete("team-a") shouldBe true
    }

    test("the creator survives a move but neither identity survives a completed stop") {
        fun identities() = TestDatabase.dataSource.connection.use { connection ->
            connection.prepareStatement(
                "SELECT created_by, updated_by FROM bigquery_export.destinations WHERE team = ?",
            ).use { statement ->
                statement.setString(1, "team-a")
                statement.executeQuery().use { rows ->
                    if (rows.next()) rows.getString("created_by") to rows.getString("updated_by") else null
                }
            }
        }

        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        repository.update(created, "team-a-prod-1234", "lumi_ny", emptyList(), "B234567", now.plusSeconds(1))
        repository.markStopping("team-a", now.plusSeconds(2)) shouldBe true
        identities() shouldBe ("A123456" to "B234567")

        repository.delete("team-a", onlyIfStopping = true) shouldBe true
        identities().shouldBeNull()
        repository.create("team-a", "team-a-prod-1234", "lumi_ny", emptyList(), "C345678", now.plusSeconds(3))
        identities() shouldBe ("C345678" to "C345678")
    }

    test("the latest run start per team stays when the export is moved, stopped and set up again") {
        val created = repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull()
        repository.markStarted("team-a", now.plusSeconds(5)).shouldNotBeNull().teamLastRunStartedAt shouldBe now.plusSeconds(5)

        repository.update(created, "team-a-prod-1234", "lumi_ny", emptyList(), "A123456", now.plusSeconds(10)).shouldNotBeNull().let { moved ->
            moved.lastRunStartedAt.shouldBeNull()
            moved.teamLastRunStartedAt shouldBe now.plusSeconds(5)
        }
        repository.delete("team-a") shouldBe true
        repository.create("team-a", "team-a-prod-1234", "lumi", emptyList(), "A123456", now.plusSeconds(20)).shouldNotBeNull()
            .teamLastRunStartedAt shouldBe now.plusSeconds(5)

        // An older start never replaces a newer one.
        repository.markStarted("team-a", now.plusSeconds(1)).shouldNotBeNull().teamLastRunStartedAt shouldBe now.plusSeconds(5)
        repository.find("team-a").shouldNotBeNull().teamLastRunStartedAt shouldBe now.plusSeconds(5)
        repository.create("team-b", "team-b-prod-1234", "lumi", emptyList(), "A123456", now).shouldNotBeNull().teamLastRunStartedAt.shouldBeNull()
    }

    test("requesting a run without a destination reports that nothing was queued") {
        repository.requestRun("team-a", now) shouldBe false
        repository.delete("team-a") shouldBe false
    }

    test("streams only the team's rows inside the retention window, newest first") {
        val fresh = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS)
        insertTestFeedbackWithJson(id = "a-new", team = "team-a", feedbackJson = """{"surveyId":"s1","answers":[]}""", opprettet = fresh.minusDays(1))
        insertTestFeedbackWithJson(id = "a-old", team = "team-a", feedbackJson = """{"surveyId":"s1","answers":[]}""", opprettet = fresh.minusDays(30))
        insertTestFeedbackWithJson(id = "a-expired", team = "team-a", feedbackJson = """{"surveyId":"s1","answers":[]}""", opprettet = fresh.minusMonths(12).minusDays(1))
        insertTestFeedbackWithJson(id = "b-new", team = "team-b", feedbackJson = """{"surveyId":"s1","answers":[]}""", opprettet = fresh.minusHours(1))
        TestDatabase.dataSource.connection.use { connection ->
            connection.createStatement().use {
                it.execute("INSERT INTO survey_metadata (team, survey_id, archived_at) VALUES ('team-a', 's1', now())")
            }
            connection.commit()
        }

        val rows = mutableListOf<BigQueryExportSourceRow>()
        repository.withExportLock { lock ->
            lock.readExportSnapshot("team-a", 12) { snapshot -> snapshot.forEachRow { rows += it } }
        }.shouldNotBeNull()

        rows.map { it.feedbackId } shouldContainExactly listOf("a-new", "a-old")
        rows.map { it.surveyId }.distinct() shouldContainExactly listOf("s1")
        rows.all { it.surveyArchived } shouldBe true
        rows.first().receivedAt shouldBe fresh.minusDays(1).toInstant()
    }

    test("selects exact app and survey pairs within the team and uses the stored survey ID as fallback") {
        val selected = listOf(BigQuerySurvey("web", "s1"), BigQuerySurvey("app", "s2"))
        insertTestFeedbackWithJson("web-s1", "team-a", "web", """{"surveyId":"s1"}""")
        insertTestFeedbackWithJson("app-s1", "team-a", "app", """{"surveyId":"s1"}""")
        insertTestFeedbackWithJson("web-s2", "team-a", "web", """{"surveyId":"s2"}""")
        insertTestFeedbackWithJson("app-s2", "team-a", "app", """{"surveyId":""}""")
        insertTestFeedbackWithJson("other", "team-b", "app", """{"surveyId":"s2"}""")
        TestDatabase.dataSource.connection.use { connection ->
            connection.createStatement().use { it.execute("UPDATE feedback SET survey_id = 's2' WHERE id = 'app-s2'") }
            connection.commit()
        }

        val ids = mutableListOf<String>()
        repository.withExportLock { lock ->
            lock.readExportSnapshot("team-a", 12, selected) { snapshot -> snapshot.forEachRow { ids += it.feedbackId } }
        }.shouldNotBeNull()
        ids.sorted() shouldContainExactly listOf("app-s2", "web-s1")
    }

    test("reads ordered fields only for the exact flow stored with the submission") {
        TestDatabase.dataSource.connection.use { connection ->
            connection.createStatement().use { statement ->
                statement.execute(
                    """
                        INSERT INTO analysis_control.analysis_source_contracts
                            (team, app, survey_id, definition_hash, flow_hash, definition, flow_definition)
                        VALUES
                            ('team-a', 'web', 's1', repeat('a', 64), repeat('b', 64), '{}',
                             '{"schemaVersion":1,"evaluatorVersion":"visible-if-v1","fields":[{"fieldId":"z"},{"fieldId":"a"}]}'),
                            ('team-a', 'web', 's1', repeat('a', 64), repeat('c', 64), '{}',
                             '{"schemaVersion":1,"evaluatorVersion":"visible-if-v1","fields":[{"fieldId":"a"},{"fieldId":"z"}]}')
                    """.trimIndent(),
                )
                statement.execute(
                    """
                        INSERT INTO feedback (id, opprettet, team, app, survey_id, definition_hash, flow_hash, feedback_json)
                        VALUES
                            ('exact', now(), 'team-a', 'web', 's1', repeat('a', 64), repeat('b', 64), '{"surveyId":"s1"}'),
                            ('legacy', now(), 'team-a', 'web', 's1', repeat('a', 64), NULL, '{"surveyId":"s1"}'),
                            ('mismatch', now(), 'team-a', 'web', 's1', repeat('a', 64), repeat('c', 64), '{"surveyId":"s2"}')
                    """.trimIndent(),
                )
            }
            connection.commit()
        }

        val rows = mutableListOf<BigQueryExportSourceRow>()
        repository.withExportLock { lock ->
            lock.readExportSnapshot("team-a", 12) { snapshot -> snapshot.forEachRow { rows += it } }
        }.shouldNotBeNull()

        rows.size shouldBe 3
        rows.single { it.feedbackId == "exact" }.questionIds shouldContainExactly listOf("z", "a")
        rows.filter { it.feedbackId != "exact" }.all { it.questionIds.isEmpty() } shouldBe true
    }

    test("a run holds one connection: the snapshot runs on the lock's connection, and the lock stays after it") {
        insertTestFeedbackWithJson(id = "a-1", team = "team-a", feedbackJson = """{"surveyId":"s1","answers":[]}""")
        val pool = (TestDatabase.dataSource as HikariDataSource).hikariPoolMXBean

        repository.withExportLock { lock ->
            lock.readExportSnapshot("team-a", 12) { snapshot ->
                snapshot.forEachRow { }
                pool.activeConnections shouldBe 1
            }
            // A second caller still cannot take the lock after the snapshot transaction ended.
            repository.withExportLock { "second" }.shouldBeNull()
        }.shouldNotBeNull()
    }

    test("only one caller at a time gets the export lock") {
        val insideLock = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        coroutineScope {
            val holder = async {
                repository.withExportLock {
                    insideLock.complete(Unit)
                    release.await()
                    "first"
                }
            }
            insideLock.await()
            repository.withExportLock { "second" }.shouldBeNull()
            release.complete(Unit)
            holder.await() shouldBe "first"
        }
        repository.withExportLock { "third" } shouldNotBe null
    }
})
