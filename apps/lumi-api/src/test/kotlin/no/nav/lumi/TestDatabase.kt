package no.nav.lumi

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import no.nav.lumi.config.DatabaseHolder
import org.flywaydb.core.Flyway
import org.testcontainers.containers.PostgreSQLContainer
import org.testcontainers.containers.wait.strategy.HostPortWaitStrategy
import javax.sql.DataSource

class PsqlContainer : PostgreSQLContainer<PsqlContainer>(
    "postgres:${System.getProperty("lumi.postgresMajor", "17")}-alpine"
)

/**
 * Test database configuration using Testcontainers.
 * Provides a clean, isolated PostgreSQL instance for each test run.
 */
object TestDatabase {
    private val container: PsqlContainer by lazy {
        PsqlContainer().apply {
            withDatabaseName("lumi_test")
            withUsername("test")
            withPassword("test")
            setWaitStrategy(HostPortWaitStrategy())
            start()
        }
    }
    
    private var _dataSource: HikariDataSource? = null
    @Volatile
    private var initialized: Boolean = false
    
    val dataSource: DataSource
        get() = synchronized(this) {
            _dataSource ?: createDataSource().also {
                _dataSource = it
                // Initialize the production DatabaseHolder with test datasource
                DatabaseHolder.initializeForTesting(it)
            }
        }
    
    private fun createDataSource(): HikariDataSource {
        return HikariDataSource(HikariConfig().apply {
            jdbcUrl = container.jdbcUrl
            username = container.username
            password = container.password
            maximumPoolSize = 3
            minimumIdle = 1
            isAutoCommit = false
            transactionIsolation = "TRANSACTION_READ_COMMITTED"
            poolName = "lumi-test-pool"
            // Keep date bucketing tests independent of the developer machine's timezone.
            connectionInitSql = "SET TIME ZONE 'UTC'"
        })
    }
    
    /**
     * Initialize the test database: run migrations and connect Exposed.
     */
    fun initialize() {
        synchronized(this) {
            if (initialized) {
                DatabaseHolder.connect()
                return
            }

            // Run migrations
            Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .cleanDisabled(false)
                .load()
                .migrate()

            DatabaseHolder.connect()
            initialized = true
        }
    }
    
    /**
     * Clear all data from the database (for test isolation).
     */
    fun clearAllData() {
        dataSource.connection.use { conn ->
            conn.createStatement().use { stmt ->
                // Production history is protected from TRUNCATE. Disable only
                // the named triggers inside this rolled-back-on-failure
                // test cleanup transaction.
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_product_audit_events " +
                        "DISABLE TRIGGER trg_analysis_product_audit_truncate_immutable",
                )
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_product_releases " +
                        "DISABLE TRIGGER trg_analysis_product_release_truncate_immutable",
                )
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_source_contracts " +
                        "DISABLE TRIGGER trg_analysis_source_contract_reject_truncate",
                )
                listOf(
                    "analysis_product_snapshot_activations" to
                        "trg_analysis_product_snapshot_activation_immutable_table",
                    "analysis_effective_plan_generations" to
                        "trg_analysis_effective_generation_truncate_immutable",
                    "analysis_effective_specs" to
                        "trg_analysis_effective_spec_truncate_immutable",
                    "analysis_effective_atoms" to
                        "trg_analysis_effective_atom_truncate_immutable",
                ).forEach { (table, trigger) ->
                    stmt.execute("ALTER TABLE analysis_control.$table DISABLE TRIGGER $trigger")
                }
                stmt.execute(
                    "TRUNCATE TABLE analysis_control.analysis_product_snapshot_activations, " +
                        "analysis_control.analysis_effective_atoms, " +
                        "analysis_control.analysis_effective_specs, " +
                        "analysis_control.analysis_effective_plan_generations, " +
                        "analysis_control.analysis_product_audit_events, " +
                        "analysis_control.analysis_product_releases, " +
                        "analysis_control.analysis_product_drafts, " +
                        "analysis_control.analysis_products, " +
                        "analysis_control.analysis_source_contract_observations, " +
                        "analysis_control.analysis_source_contracts, " +
                        "analysis_control.analysis_sources, " +
                        "rating_marker, feedback, survey_definitions, survey_metadata, " +
                        "survey_authoring_revisions, survey_authoring_projects, " +
                        "feedback_retention_job_state, bigquery_export.destinations, bigquery_export.team_runs, " +
                        "feedback_redaction.team_state CASCADE"
                )
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_product_audit_events " +
                        "ENABLE TRIGGER trg_analysis_product_audit_truncate_immutable",
                )
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_product_releases " +
                        "ENABLE TRIGGER trg_analysis_product_release_truncate_immutable",
                )
                stmt.execute(
                    "ALTER TABLE analysis_control.analysis_source_contracts " +
                        "ENABLE TRIGGER trg_analysis_source_contract_reject_truncate",
                )
                listOf(
                    "analysis_product_snapshot_activations" to
                        "trg_analysis_product_snapshot_activation_immutable_table",
                    "analysis_effective_plan_generations" to
                        "trg_analysis_effective_generation_truncate_immutable",
                    "analysis_effective_specs" to
                        "trg_analysis_effective_spec_truncate_immutable",
                    "analysis_effective_atoms" to
                        "trg_analysis_effective_atom_truncate_immutable",
                ).forEach { (table, trigger) ->
                    stmt.execute("ALTER TABLE analysis_control.$table ENABLE TRIGGER $trigger")
                }
            }
            conn.commit()
        }
    }
    
    /**
     * Reset the database holder after tests.
     */
    fun reset() {
        DatabaseHolder.reset()
        synchronized(this) {
            _dataSource?.close()
            _dataSource = null
            initialized = false
        }
    }
}
