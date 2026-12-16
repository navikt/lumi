package no.nav.lumi.routes

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import no.nav.lumi.TestDatabase
import no.nav.lumi.createTestClient
import no.nav.lumi.insertTestFeedback
import no.nav.lumi.testModule

class SearchTermsTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }
    beforeTest { TestDatabase.clearAllData() }

    for (route in listOf("feedback", "export")) {
        val path = "/api/v1/intern/$route?team=flex"

        test("$route applies search in the body to the authorized team") {
            testApplication {
                application { testModule() }
                insertTestFeedback(team = "flex", app = "test", text = "syntetisk fjell")
                insertTestFeedback(team = "flex", app = "test", text = "annen tekst")
                insertTestFeedback(team = "annet", app = "test", text = "syntetisk skog")
                val client = createTestClient()
                client.post(path).status shouldBe HttpStatusCode.Unauthorized
                val response = client.post(path) {
                    bearerAuth("test-token")
                    contentType(ContentType.Application.Json)
                    setBody("""{"query":"syntetisk"}""")
                }
                response.status shouldBe HttpStatusCode.OK
                val text = response.bodyAsText()
                text shouldContain "syntetisk fjell"
                text shouldNotContain "annen tekst"
                text shouldNotContain "syntetisk skog"
            }
        }

        test("$route rejects ambiguous or invalid search without echoing input") {
            testApplication {
                application { testModule() }
                val client = createTestClient()
                for ((suffix, body) in listOf(
                    "&query=synthetic" to """{"query":"another"}""",
                    "" to """{"query":"synthetic","phrase":"tekst:ord"}""",
                    "" to """{"query":"synthetic""",
                    "" to """{"phrase":"synthetic"}""",
                    "" to """{"query":"${"q".repeat(201)}"}""",
                )) {
                    val response = client.post(path + suffix) {
                        bearerAuth("test-token")
                        contentType(ContentType.Application.Json)
                        setBody(body)
                    }
                    response.status shouldBe HttpStatusCode.BadRequest
                    response.bodyAsText() shouldNotContain "synthetic"
                }
            }
        }
    }
})
