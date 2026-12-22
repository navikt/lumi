package no.nav.lumi.routes

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import io.micrometer.prometheusmetrics.PrometheusConfig
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import no.nav.lumi.TestDatabase
import no.nav.lumi.config.BigQueryExportEnv
import no.nav.lumi.config.BigQueryExportObservability
import no.nav.lumi.createTestClient
import no.nav.lumi.insertTestFeedbackWithJson
import no.nav.lumi.integrations.bigquery.FakeBigQueryGateway
import no.nav.lumi.integrations.nais.NaisApiResult
import no.nav.lumi.repository.BigQueryExportRepository
import no.nav.lumi.service.BigQueryExportService
import no.nav.lumi.service.TeamProjectLookup
import no.nav.lumi.testModule

class BigQueryExportRoutesTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }
    beforeTest { TestDatabase.clearAllData() }

    val path = "/api/v1/intern/bigquery-export"
    val project = "team-test-prod-1234"

    fun availableService(
        gateway: FakeBigQueryGateway = FakeBigQueryGateway(),
        freeTextTeams: Set<String> = emptySet(),
    ) = BigQueryExportService(
        env = BigQueryExportEnv(enabled = true, jobProjectId = "team-esyfo-prod-bbe6", freeTextTeams = freeTextTeams),
        repository = BigQueryExportRepository(dataSourceProvider = { TestDatabase.dataSource }),
        gateway = gateway,
        teamProjects = TeamProjectLookup { NaisApiResult.Success(project) },
        observability = BigQueryExportObservability(PrometheusMeterRegistry(PrometheusConfig.DEFAULT)),
    )

    fun body(
        projectId: String = project,
        datasetId: String = "lumi",
        selected: String = "null",
        freeText: String = "[]",
        extra: String = "",
    ) = """{"projectId":"$projectId","datasetId":"$datasetId","selectedSurveys":$selected,"freeTextSurveys":$freeText,"freeTextInAnswers":true$extra}"""

    test("requires authentication and access to the team") {
        testApplication {
            application { testModule() }
            val client = createTestClient()

            client.get("$path?team=team-test").status shouldBe HttpStatusCode.Unauthorized
            client.get("$path?team=not-my-team") { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe
                HttpStatusCode.Forbidden
            client.delete("$path?team=not-my-team") { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe
                HttpStatusCode.Forbidden
        }
    }

    test("requires an explicit team instead of falling back to the first team") {
        testApplication {
            application { testModule() }
            val client = createTestClient()

            client.get(path) { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe HttpStatusCode.BadRequest
            client.put(path) {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body())
            }.status shouldBe HttpStatusCode.BadRequest
        }
    }

    test("reports an unavailable export where the environment has not enabled it") {
        testApplication {
            application { testModule() }
            val client = createTestClient()

            val status = client.get("$path?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }
            status.status shouldBe HttpStatusCode.OK
            status.bodyAsText() shouldContain "\"available\":false"

            client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body())
            }.status shouldBe HttpStatusCode.Conflict
        }
    }

    test("rejects malformed, unknown and oversized request bodies") {
        val service = availableService()
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()

            suspend fun put(text: String) = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(text)
            }.status

            put(body(projectId = "Not_A_Project")) shouldBe HttpStatusCode.BadRequest
            put(body(datasetId = "lumi-data")) shouldBe HttpStatusCode.BadRequest
            put(body(extra = ""","team":"another-team"""")) shouldBe HttpStatusCode.BadRequest
            put("{not json") shouldBe HttpStatusCode.BadRequest
            put(body(extra = ""","x":"${"a".repeat(660_000)}"""")) shouldBe HttpStatusCode.PayloadTooLarge
            put(body(selected = "[]")) shouldBe HttpStatusCode.BadRequest
            put(body(selected = """[{"app":"demo","surveyId":" "}]""")) shouldBe HttpStatusCode.BadRequest
            put(body(freeText = "null")) shouldBe HttpStatusCode.BadRequest
            put(body(extra = ""","includeFreeText":true""")) shouldBe HttpStatusCode.BadRequest
            // Confirmation cannot override the environment's restriction on free text.
            put(body(freeText = """[{"app":"demo","surveyId":"s"}]""", extra = ""","freeTextPvkConfirmed":true""")) shouldBe HttpStatusCode.BadRequest
            put("""{"projectId":"$project","datasetId":"lumi","includeFreeText":true}""") shouldBe HttpStatusCode.BadRequest
            client.get("$path?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }
                .bodyAsText() shouldContain "\"freeTextAvailable\":false"
        }
    }

    test("answers 422 with problems when the dataset is not ready, and saves when it is") {
        val gateway = FakeBigQueryGateway()
        val service = availableService(gateway)
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()

            val rejected = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body())
            }
            rejected.status shouldBe HttpStatusCode.UnprocessableEntity
            rejected.bodyAsText() shouldContain "DATASET_NOT_FOUND"

            gateway.addDataset(project, "lumi", mapOf("lumi-team" to "team-test"))
            val verified = client.post("$path/verify?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody("""{"projectId":"$project","datasetId":"lumi"}""")
            }
            verified.status shouldBe HttpStatusCode.OK
            verified.bodyAsText() shouldContain "\"ok\":true"

            val saved = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body())
            }
            saved.status shouldBe HttpStatusCode.OK
            saved.bodyAsText() shouldContain "\"runState\":\"QUEUED\""
            saved.bodyAsText() shouldContain "\"freeTextSurveys\":[]"
            saved.bodyAsText() shouldContain "\"freeTextEligibleSurveys\":[]"
            saved.bodyAsText() shouldContain "\"includeFreeText\":false"
            saved.bodyAsText().contains("pseudonym") shouldBe false
        }
    }

    test("only the per-survey request can grant or revoke a team's text permissions") {
        val gateway = FakeBigQueryGateway().apply { addDataset(project, "lumi", mapOf("lumi-team" to "team-test")) }
        val service = availableService(gateway, freeTextTeams = setOf("team-test"))
        insertTestFeedbackWithJson(
            feedbackJson = """{"surveyId":"s1","answers":[{"fieldId":"q","fieldType":"TEXT","value":{"type":"text","text":"Hei"}}]}""",
        )
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()
            suspend fun put(text: String) = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(text)
            }

            val pairs = """[{"app":"app-test","surveyId":"s1"}]"""
            put(body(freeText = pairs)).status shouldBe HttpStatusCode.Conflict
            put(body(freeText = pairs, extra = ""","freeTextPvkConfirmed":false""")).status shouldBe HttpStatusCode.Conflict
            service.status("team-test").destination.shouldBeNull()
            val response = put(body(freeText = pairs, extra = ""","freeTextPvkConfirmed":true"""))
            response.status shouldBe HttpStatusCode.OK
            val status = response.bodyAsText()
            status shouldContain "\"freeTextEligibleSurveys\":$pairs"
            status shouldContain "\"freeTextSurveys\":$pairs"
            status shouldContain "\"includeFreeText\":true"
            put(body(freeText = pairs)).status shouldBe HttpStatusCode.OK

            val before = service.status("team-test").destination.shouldNotBeNull()
            for (flag in listOf(true, false)) {
                val stale = """{"projectId":"$project","datasetId":"lumi","selectedSurveys":null,"includeFreeText":$flag,"freeTextInAnswers":true}"""
                put(stale).status shouldBe HttpStatusCode.BadRequest
            }
            put("""{"projectId":"$project","datasetId":"lumi","selectedSurveys":null,"freeTextInAnswers":true}""")
                .status shouldBe HttpStatusCode.BadRequest
            service.status("team-test").destination.shouldNotBeNull().freeTextSurveys shouldBe before.freeTextSurveys
            put(body()).status shouldBe HttpStatusCode.OK
            // A tab showing the old selection must not turn free text back on after a revocation.
            val stale = put(body(freeText = pairs))
            stale.status shouldBe HttpStatusCode.Conflict
            stale.bodyAsText() shouldContain "PVK"
            service.status("team-test").destination.shouldNotBeNull().includeFreeText shouldBe false
        }
    }

    test("a larger selection round-trips and cannot be reset by a dashboard from before the upgrade") {
        val gateway = FakeBigQueryGateway().apply { addDataset(project, "lumi", mapOf("lumi-team" to "team-test")) }
        val service = availableService(gateway)
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()
            val selection = (1..120).joinToString(",") { """{"app":"app","surveyId":"kartlegging-$it"}""" }
            val saved = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body(selected = "[$selection]"))
            }
            saved.status shouldBe HttpStatusCode.OK
            saved.bodyAsText() shouldContain "kartlegging-120"
            client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody("""{"projectId":"$project","datasetId":"lumi","includeFreeText":false}""")
            }.status shouldBe HttpStatusCode.BadRequest
            service.status("team-test").destination.shouldNotBeNull().selectedSurveys?.size shouldBe 120
        }
    }

    test("a stop during a run answers that the export is stopping, and changes wait with 409") {
        val gateway = FakeBigQueryGateway().apply { addDataset(project, "lumi", mapOf("lumi-team" to "team-test")) }
        val service = availableService(gateway)
        val repository = BigQueryExportRepository(dataSourceProvider = { TestDatabase.dataSource })
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()

            suspend fun put() = client.put("$path?team=team-test") {
                header(HttpHeaders.Authorization, "Bearer token")
                contentType(ContentType.Application.Json)
                setBody(body())
            }
            put().status shouldBe HttpStatusCode.OK

            // Another replica is exporting, so the stop cannot finish at once.
            repository.withExportLock {
                val stopped = client.delete("$path?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }
                stopped.status shouldBe HttpStatusCode.OK
                stopped.bodyAsText() shouldContain "\"tablesRemoved\":false"
                stopped.bodyAsText() shouldContain "\"stopping\":true"
            }.shouldNotBeNull()

            client.get("$path?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }
                .bodyAsText() shouldContain "\"stopping\":true"
            put().let { refused ->
                refused.status shouldBe HttpStatusCode.Conflict
                refused.bodyAsText() shouldContain "Lumi stopper eksporten"
            }
            client.post("$path/run?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe
                HttpStatusCode.Conflict

            service.runDueExports()
            service.status("team-test").destination.shouldBeNull()
        }
    }

    test("running or stopping an export that is not set up answers 404") {
        val service = availableService()
        testApplication {
            application { testModule(bigQueryExportService = { service }) }
            val client = createTestClient()

            client.post("$path/run?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe
                HttpStatusCode.NotFound
            client.delete("$path?team=team-test") { header(HttpHeaders.Authorization, "Bearer token") }.status shouldBe
                HttpStatusCode.NotFound
        }
    }
})
