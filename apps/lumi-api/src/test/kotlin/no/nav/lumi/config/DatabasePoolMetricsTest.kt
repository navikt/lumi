package no.nav.lumi.config

import com.zaxxer.hikari.HikariDataSource
import io.kotest.assertions.nondeterministic.eventually
import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import no.nav.lumi.TestDatabase
import kotlin.time.Duration.Companion.seconds

class DatabasePoolMetricsTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }

    test("each pool reports its own active connections, queue and timeouts until it closes") {
        val db = TestDatabase.dataSource as HikariDataSource
        val config = ServerEnv.DatabaseEnv.forLocal(username = db.username, password = db.password)
            .copy(jdbcUrl = db.jdbcUrl)

        for (pool in listOf(MAIN_POOL, SUBMISSION_POOL, READINESS_POOL)) {
            val single = pool.copy(maximumPoolSize = 1, minimumIdle = 1, connectionTimeoutMillis = 5000)
            createDataSource(config, single).use { source ->
                coroutineScope {
                    val waiting = source.connection.use {
                        val request = async(Dispatchers.IO) { source.connection.use { it.isValid(1) } }
                        eventually(3.seconds) {
                            val metrics = appMicrometerRegistry.scrape()
                            val labels = "{pool=\"${pool.name}\"}"
                            metrics shouldContain "hikaricp_connections_active$labels 1"
                            metrics shouldContain "hikaricp_connections_pending$labels 1"
                            metrics shouldContain "hikaricp_connections_timeout_total$labels 0"
                        }
                        request
                    }
                    waiting.await() shouldBe true
                }
            }
            appMicrometerRegistry.find("hikaricp.connections.active").tag("pool", pool.name).gauge() shouldBe null
        }
    }
})
