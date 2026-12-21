package no.nav.lumi.repository

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.shouldBe
import no.nav.lumi.PsqlContainer
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.MigrationVersion
import java.sql.DriverManager

class BigQueryExportMigrationTest : FunSpec({
    val container = PsqlContainer()
    beforeSpec { container.start() }
    afterSpec { container.stop() }

    fun migrate(target: String) {
        Flyway.configure()
            .dataSource(container.jdbcUrl, container.username, container.password)
            .locations("classpath:db/migration")
            .connectRetries(5)
            .target(MigrationVersion.fromVersion(target))
            .load()
            .migrate()
    }

    test("migrates legacy exports with the same dataset and key, text disabled and only active exports queued") {
        migrate("29")
        DriverManager.getConnection(container.jdbcUrl, container.username, container.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute(
                    """
                        INSERT INTO bigquery_export.destinations
                            (team, project_id, dataset_id, include_free_text, pseudonym_key, created_by, updated_by,
                             last_run_status, last_success_at, last_success_rows, stop_requested_at)
                        SELECT team, 'team-a-prod-1234', 'lumi', TRUE, decode(repeat('ab', 32), 'hex'), 'a', 'a',
                               'SUCCEEDED', now(), '{"svar":2,"innsendinger":1,"fritekst":1}'::jsonb, stopped
                        FROM (VALUES ('active', NULL), ('stopping', now())) AS legacy(team, stopped)
                    """.trimIndent(),
                )
                migrate("30")
                statement.executeQuery("SELECT * FROM bigquery_export.destinations ORDER BY team").use { rows ->
                    for (team in listOf("active", "stopping")) {
                        rows.next() shouldBe true
                        rows.getString("team") shouldBe team
                        rows.getString("dataset_id") shouldBe "lumi"
                        rows.getBytes("pseudonym_key").contentEquals(ByteArray(32) { 0xab.toByte() }) shouldBe true
                        rows.getBoolean("include_free_text") shouldBe false
                        rows.getBoolean("include_free_text_in_answers") shouldBe false
                        rows.getString("selected_surveys").shouldBeNull()
                        (rows.getTimestamp("run_requested_at") != null) shouldBe (team == "active")
                    }
                }
            }
        }
    }
})
