package no.nav.lumi.config

import io.ktor.server.application.Application
import io.micrometer.core.instrument.Gauge
import io.micrometer.core.instrument.MeterRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import no.nav.lumi.repository.FeedbackRetentionRepository
import no.nav.lumi.service.FeedbackRetentionService
import org.slf4j.LoggerFactory
import java.sql.SQLException
import java.time.Duration
import java.time.Instant
import javax.sql.DataSource

fun Application.configureDatabaseCapacity() {
    if (!ServerEnv.current.nais.isNais) return

    val metrics = DatabaseCapacityMetrics(appMicrometerRegistry)
    launch(Dispatchers.IO) {
        delay(Duration.ofMinutes(1).toMillis())
        while (isActive) {
            metrics.refresh(DatabaseHolder.dataSource)
            delay(Duration.ofHours(1).toMillis())
        }
    }
}

// Read one row beyond each decision boundary. Scrapes never borrow a connection.
private const val ROW_LIMIT = 275_710 + 1 // ADR 0005
private const val OVERDUE_LIMIT = FeedbackRetentionRepository.MAX_DELETE_BATCH_SIZE *
    FeedbackRetentionRepository.MAX_DELETE_BATCHES_PER_RUN + 1

internal class DatabaseCapacityMetrics(registry: MeterRegistry) {
    private data class Sample(val bytes: Long, val rows: Long, val overdue: Long, val timestamp: Long)

    @Volatile
    private var latest: Sample? = null

    init {
        Gauge.builder("lumi_database_size_bytes", this) { it.latest?.bytes?.toDouble() ?: Double.NaN }
            .description("Size of the current PostgreSQL database in bytes")
            .register(registry)
        Gauge.builder("lumi_database_feedback_rows_capped", this) { it.latest?.rows?.toDouble() ?: Double.NaN }
            .description("Stored responses, capped at $ROW_LIMIT")
            .register(registry)
        Gauge.builder("lumi_database_overdue_rows_capped", this) { it.latest?.overdue?.toDouble() ?: Double.NaN }
            .description("Responses older than the retention cutoff, capped at $OVERDUE_LIMIT")
            .register(registry)
        Gauge.builder("lumi_database_sample_timestamp_seconds", this) { it.latest?.timestamp?.toDouble() ?: 0.0 }
            .description("Unix time of the current capacity sample, zero when unavailable")
            .register(registry)
    }

    fun refresh(dataSource: DataSource) {
        latest = try {
            dataSource.connection.use { connection ->
                connection.isReadOnly = true
                val sample = connection.prepareStatement(
                    """
                    SELECT pg_database_size(current_database()) AS bytes,
                           (SELECT count(*) FROM (SELECT 1 FROM feedback LIMIT ?) stored) AS stored_rows,
                           (SELECT count(*) FROM (
                               SELECT 1 FROM feedback
                               WHERE opprettet < (
                                   (now() AT TIME ZONE 'UTC' - make_interval(months => ?)) AT TIME ZONE 'UTC'
                               )
                               LIMIT ?
                           ) expired) AS overdue_rows
                    """.trimIndent()
                ).use { statement ->
                    statement.queryTimeout = 2
                    statement.setInt(1, ROW_LIMIT)
                    statement.setInt(2, FeedbackRetentionService.RESPONSE_RETENTION_MONTHS)
                    statement.setInt(3, OVERDUE_LIMIT)
                    statement.executeQuery().use { result ->
                        check(result.next())
                        Sample(
                            result.getLong("bytes"),
                            result.getLong("stored_rows"),
                            result.getLong("overdue_rows"),
                            Instant.now().epochSecond,
                        )
                    }
                }
                connection.commit()
                sample
            }
        } catch (cause: SQLException) {
            LoggerFactory.getLogger(DatabaseCapacityMetrics::class.java)
                .warn("Database capacity sample unavailable (SQL state {})", cause.sqlState)
            null
        }
    }
}
