package no.nav.lumi.config

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import io.micrometer.prometheusmetrics.PrometheusConfig
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import no.nav.lumi.TestDatabase
import java.sql.SQLException
import javax.sql.DataSource

class DatabaseCapacityTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }
    beforeTest { TestDatabase.clearAllData() }

    test("scrapes serve a cached, unlabelled sample across teams and never issue queries") {
        val registry = PrometheusMeterRegistry(PrometheusConfig.DEFAULT)
        val metrics = DatabaseCapacityMetrics(registry)
        val source = TestDatabase.dataSource
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped NaN"
        metrics.refresh(source)
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped 0.0"
        source.connection.use { connection ->
            connection.isReadOnly shouldBe false
            connection.createStatement().use {
                it.executeUpdate(
                    """
                    INSERT INTO feedback (opprettet, feedback_json, team, app)
                    VALUES (now() - interval '13 months', '{}', 'team-a', 'app-a'),
                           (now() - interval '11 months', '{}', 'team-b', 'app-b')
                    """.trimIndent()
                )
            }
            connection.commit()
        }
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped 0.0"
        metrics.refresh(source)
        val scrape = registry.scrape()
        scrape shouldContain "lumi_database_feedback_rows_capped 2.0"
        scrape shouldContain "lumi_database_overdue_rows_capped 1.0"
        scrape shouldNotContain "team-a"
        scrape shouldNotContain "app-b"
        scrape shouldNotContain "{"
        (registry.get("lumi_database_size_bytes").gauge().value() > 0) shouldBe true
        (registry.get("lumi_database_sample_timestamp_seconds").gauge().value() > 0) shouldBe true
    }

    test("a failed read does not look like a fresh or empty database and the next poll recovers") {
        val registry = PrometheusMeterRegistry(PrometheusConfig.DEFAULT)
        val metrics = DatabaseCapacityMetrics(registry)
        val source = TestDatabase.dataSource
        metrics.refresh(source)
        metrics.refresh(object : DataSource by source {
            override fun getConnection(): Nothing = throw SQLException("busy")
        })
        registry.scrape() shouldContain "lumi_database_size_bytes NaN"
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped NaN"
        registry.scrape() shouldContain "lumi_database_overdue_rows_capped NaN"
        registry.scrape() shouldContain "lumi_database_sample_timestamp_seconds 0.0"
        metrics.refresh(source)
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped 0.0"
    }

    test("retention backlog is bounded one row past the daily budget and never deletes anything") {
        val registry = PrometheusMeterRegistry(PrometheusConfig.DEFAULT)
        val metrics = DatabaseCapacityMetrics(registry)
        TestDatabase.dataSource.connection.use { connection ->
            connection.createStatement().use {
                it.executeUpdate(
                    """
                    INSERT INTO feedback (opprettet, feedback_json, team, app)
                    SELECT now() - interval '13 months', '{}', 'team-a', 'app-a'
                    FROM generate_series(1, 2502)
                    """.trimIndent()
                )
            }
            connection.commit()
        }
        metrics.refresh(TestDatabase.dataSource)
        registry.scrape() shouldContain "lumi_database_overdue_rows_capped 2501.0"
        registry.scrape() shouldContain "lumi_database_feedback_rows_capped 2502.0"
    }
})
