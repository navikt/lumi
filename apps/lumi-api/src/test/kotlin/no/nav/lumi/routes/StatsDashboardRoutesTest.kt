package no.nav.lumi.routes

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.doubles.plusOrMinus
import io.kotest.matchers.maps.shouldContainKey
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.shouldBe
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.delete
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.encodeURLParameter
import io.ktor.server.testing.testApplication
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import no.nav.lumi.TestDatabase
import no.nav.lumi.createTestClient
import no.nav.lumi.domain.FieldStats
import no.nav.lumi.domain.FieldType
import no.nav.lumi.domain.FeedbackDto
import no.nav.lumi.domain.FeedbackPage
import no.nav.lumi.domain.FeedbackStats
import no.nav.lumi.domain.QuestionTrendResponse
import no.nav.lumi.insertTestFeedbackWithJson
import no.nav.lumi.testModule
import java.time.OffsetDateTime

class StatsDashboardRoutesTest : FunSpec({

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    fun feedbackJson(
        surveyId: String,
        pathname: String,
        deviceType: String,
        rating: Int,
        text: String?,
        startedAt: OffsetDateTime,
        submittedAt: OffsetDateTime,
        screenResolutionBucket: String? = null,
        screenWidth: Int? = null,
        screenHeight: Int? = null,
    ): String {
        val payload = buildJsonObject {
            put("schemaVersion", 1)
            put("surveyId", surveyId)
            put("surveyType", "rating")
            putJsonObject("context") {
                put("pathname", pathname)
                put("deviceType", deviceType)
                screenResolutionBucket?.let { put("screenResolutionBucket", it) }
                if (screenWidth != null && screenHeight != null) {
                    putJsonObject("screenResolution") {
                        put("width", screenWidth)
                        put("height", screenHeight)
                    }
                }
            }
            putJsonArray("answers") {
                add(
                    buildJsonObject {
                        put("fieldId", "svar")
                        put("fieldType", "RATING")
                        putJsonObject("question") { put("label", "Hvordan opplevde du tjenesten?") }
                        putJsonObject("value") {
                            put("type", "rating")
                            put("rating", rating)
                            put("ratingVariant", "emoji")
                            put("ratingScale", 5)
                        }
                    }
                )
                if (text != null) {
                    add(
                        buildJsonObject {
                            put("fieldId", "feedback")
                            put("fieldType", "TEXT")
                            putJsonObject("question") { put("label", "Har du tilbakemelding?") }
                            putJsonObject("value") {
                                put("type", "text")
                                put("text", text)
                            }
                        }
                    )
                }
            }
            put("startedAt", startedAt.toInstant().toString())
            put("submittedAt", submittedAt.toInstant().toString())
        }

        return payload.toString()
    }

    beforeSpec {
        TestDatabase.initialize()
    }

    beforeTest {
        TestDatabase.clearAllData()
    }

    test("GET /api/v1/intern/stats/dashboard computes analytics breakdowns when not masked") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"

            val day1 = OffsetDateTime.parse("2026-01-20T10:00:00+01:00")
            val day2 = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            // 5 responses => NOT masked (threshold is 5)
            insertTestFeedbackWithJson(
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-a",
                    pathname = "/a",
                    deviceType = "desktop",
                    rating = 5,
                    text = "bra",
                    startedAt = day1.minusMinutes(1),
                    submittedAt = day1,
                    screenWidth = 390,
                    screenHeight = 844,
                ),
                opprettet = day1,
            )
            insertTestFeedbackWithJson(
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-b",
                    pathname = "/a",
                    deviceType = "desktop",
                    rating = 3,
                    text = "ok",
                    startedAt = day1.minusMinutes(2),
                    submittedAt = day1,
                    screenResolutionBucket = "1280-1919",
                    screenWidth = 390,
                    screenHeight = 844,
                ),
                opprettet = day1,
            )
            insertTestFeedbackWithJson(
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-c",
                    pathname = "/b",
                    deviceType = "mobile",
                    rating = 1,
                    text = "drlig",
                    startedAt = day1.minusMinutes(3),
                    submittedAt = day1,
                    screenWidth = 1920,
                    screenHeight = 1080,
                ),
                opprettet = day1,
            )
            insertTestFeedbackWithJson(
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-d",
                    pathname = "/b",
                    deviceType = "mobile",
                    rating = 2,
                    text = "ikke bra",
                    startedAt = day2.minusMinutes(1),
                    submittedAt = day2,
                    screenResolutionBucket = "2560-plus",
                ),
                opprettet = day2,
            )
            insertTestFeedbackWithJson(
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-e",
                    pathname = "/b",
                    deviceType = "desktop",
                    rating = 4,
                    text = "fin",
                    startedAt = day2.minusMinutes(2),
                    submittedAt = day2,
                    screenWidth = 3440,
                    screenHeight = 1440,
                ),
                opprettet = day2,
            )

            val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 5
            stats.privacy.shouldBeNull()

            stats.byDevice.size shouldBe 2
            stats.byDevice shouldContainKey "desktop"
            stats.byDevice shouldContainKey "mobile"
            stats.byDevice["desktop"]?.count shouldBe 3
            stats.byDevice["mobile"]?.count shouldBe 2

            // avg(desktop) = (5 + 3 + 4) / 3 = 4.0
            stats.byDevice["desktop"]?.averageRating shouldBe (4.0 plusOrMinus 0.0001)
            // avg(mobile) = (1 + 2) / 2 = 1.5
            stats.byDevice["mobile"]?.averageRating shouldBe (1.5 plusOrMinus 0.0001)

            stats.byScreenResolution shouldBe mapOf(
                "under-1280" to 1,
                "1280-1919" to 1,
                "1920-2559" to 1,
                "2560-plus" to 2,
            )

            stats.byPathname.size shouldBe 2
            stats.byPathname shouldContainKey "/a"
            stats.byPathname shouldContainKey "/b"

            stats.ratingByDate.size shouldBe 2
            stats.ratingByDate shouldContainKey "2026-01-20"
            stats.ratingByDate shouldContainKey "2026-01-21"

            // No surveyId => backend should not compute fieldStats (avoid heavy payload).
            stats.fieldStats shouldBe emptyList()
        }
    }

    test("the text response filter selects the same submissions in stats, trends, feedback and export") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-text-response"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")
            val ratingsAndTexts = listOf(4 to "Bra", 5 to "[MASKERT]", 2 to "", 1 to null)
            ratingsAndTexts.forEach { (rating, text) ->
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJson(
                        surveyId = surveyId,
                        pathname = "/survey",
                        deviceType = "desktop",
                        rating = rating,
                        text = text,
                        startedAt = submittedAt.minusSeconds(30),
                        submittedAt = submittedAt,
                    ),
                    opprettet = submittedAt,
                )
            }
            val client = createTestClient()
            val scope = "team=$team&app=$app&surveyId=$surveyId"

            suspend fun getBody(path: String, filters: String = ""): String {
                val response = client.get("/api/v1/intern/$path?$scope$filters") {
                    header(HttpHeaders.Authorization, "Bearer test-token")
                }
                response.status shouldBe HttpStatusCode.OK
                return response.bodyAsText()
            }

            val all = json.decodeFromString<FeedbackStats>(getBody("stats/dashboard"))
            all.totalCount shouldBe 4
            all.averageRating shouldBe 3.0

            for ((group, expectedAverage) in listOf("with" to 4.5, "without" to 1.5)) {
                val filter = "&textResponse=$group"
                val stats = json.decodeFromString<FeedbackStats>(getBody("stats/dashboard", filter))
                stats.totalCount shouldBe 2
                stats.averageRating shouldBe expectedAverage

                val trend = json.decodeFromString<QuestionTrendResponse>(
                    getBody("stats/question-trend", "$filter&fieldId=svar&interval=day")
                )
                trend.buckets.single().average shouldBe expectedAverage

                val feedback = json.decodeFromString<FeedbackPage>(getBody("feedback", filter))
                feedback.totalElements shouldBe 2
                val exported = json.decodeFromString<List<FeedbackDto>>(getBody("export", "$filter&format=json"))
                exported.map { it.id }.toSet() shouldBe feedback.content.map { it.id }.toSet()
            }

            val legacy = json.decodeFromString<FeedbackPage>(getBody("feedback", "&hasText=true"))
            legacy.totalElements shouldBe 2
            val unfiltered = json.decodeFromString<FeedbackPage>(getBody("feedback", "&hasText=false"))
            unfiltered.totalElements shouldBe 4
        }
    }

    test("GET /api/v1/intern/stats/dashboard honors explicit historical date ranges in byDate") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "historical-period-app"
            val surveyId = "historical-period-survey"
            val historicalDay = OffsetDateTime.parse("2020-01-15T10:00:00+01:00")

            repeat(5) { index ->
                val submittedAt = historicalDay.plusMinutes(index.toLong())
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJson(
                        surveyId = surveyId,
                        pathname = "/historical-period",
                        deviceType = "desktop",
                        rating = 5,
                        text = "historical-$index",
                        startedAt = submittedAt.minusSeconds(30),
                        submittedAt = submittedAt,
                    ),
                    opprettet = submittedAt,
                )
            }

            val response = createTestClient().get(
                "/api/v1/intern/stats/dashboard" +
                    "?team=$team&app=$app&surveyId=$surveyId&fromDate=2020-01-15&toDate=2020-01-15"
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK
            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 5
            stats.byDate shouldBe mapOf("2020-01-15" to 5)

            val oneSidedResponse = createTestClient().get(
                "/api/v1/intern/stats/dashboard" +
                    "?team=$team&app=$app&surveyId=$surveyId&toDate=2020-01-15"
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            oneSidedResponse.status shouldBe HttpStatusCode.OK
            val oneSidedStats = json.decodeFromString<FeedbackStats>(oneSidedResponse.bodyAsText())
            oneSidedStats.byDate shouldBe mapOf("2020-01-15" to 5)
        }
    }

    test("GET /api/v1/intern/stats/dashboard groups timeline dates in Europe Oslo") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "oslo-date-bucket-app"
            val surveyId = "oslo-date-bucket-survey"
            val lateUtc = OffsetDateTime.parse("2024-02-10T23:30:00Z")

            repeat(5) { index ->
                val submittedAt = lateUtc.plusMinutes(index.toLong())
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJson(
                        surveyId = surveyId,
                        pathname = "/oslo-date-bucket",
                        deviceType = "desktop",
                        rating = 5,
                        text = "oslo-date-$index",
                        startedAt = submittedAt.minusSeconds(30),
                        submittedAt = submittedAt,
                    ),
                    opprettet = submittedAt,
                )
            }

            val response = createTestClient().get(
                "/api/v1/intern/stats/dashboard" +
                    "?team=$team&app=$app&surveyId=$surveyId&fromDate=2024-02-11&toDate=2024-02-11"
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK
            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 5
            stats.byDate shouldBe mapOf("2024-02-11" to 5)
            stats.ratingByDate.keys shouldBe setOf("2024-02-11")
            stats.ratingByDate["2024-02-11"]?.count shouldBe 5
        }
    }

    test("GET /api/v1/intern/stats/dashboard treats blank dates as a missing period") {
        testApplication {
            application { testModule() }

            val submittedAt = OffsetDateTime.parse("2020-01-15T10:00:00+01:00")
            insertTestFeedbackWithJson(
                team = "flex",
                app = "blank-period-app",
                feedbackJson = feedbackJson(
                    surveyId = "blank-period-survey",
                    pathname = "/blank-period",
                    deviceType = "desktop",
                    rating = 5,
                    text = "historical",
                    startedAt = submittedAt.minusSeconds(30),
                    submittedAt = submittedAt,
                ),
                opprettet = submittedAt,
            )

            val response = createTestClient().get(
                "/api/v1/intern/stats/dashboard" +
                    "?team=flex&app=blank-period-app&fromDate=&toDate="
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK
            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 1
            stats.byDate shouldBe emptyMap()
        }
    }

    test("DELETE /api/v1/intern/feedback invalidates cached stats immediately") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val id = "fb-to-delete"

            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")
            insertTestFeedbackWithJson(
                id = id,
                team = team,
                app = app,
                feedbackJson = feedbackJson(
                    surveyId = "survey-x",
                    pathname = "/x",
                    deviceType = "desktop",
                    rating = 5,
                    text = "bra",
                    startedAt = submittedAt.minusSeconds(30),
                    submittedAt = submittedAt,
                ),
                opprettet = submittedAt,
            )

            val client = createTestClient()

            // Prime stats cache
            val initial = client.get("/api/v1/intern/stats/dashboard?team=$team&app=$app") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }
            initial.status shouldBe HttpStatusCode.OK
            val initialStats = json.decodeFromString<FeedbackStats>(initial.bodyAsText())
            initialStats.totalCount shouldBe 1

            // Delete the feedback
            val deleted = client.delete("/api/v1/intern/feedback/$id?team=$team") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }
            deleted.status shouldBe HttpStatusCode.NoContent

            // Must reflect deletion immediately (no waiting for cache TTL)
            val after = client.get("/api/v1/intern/stats/dashboard?team=$team&app=$app") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }
            after.status shouldBe HttpStatusCode.OK
            val afterStats = json.decodeFromString<FeedbackStats>(after.bodyAsText())
            afterStats.totalCount shouldBe 0
        }
    }

    test("GET /api/v1/intern/stats/dashboard includes fieldStats when surveyId is provided") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-42"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            val ratings = listOf(1, 2, 3, 4, 5)
            ratings.forEachIndexed { idx, rating ->
                val time = submittedAt.minusMinutes(idx.toLong())
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJson(
                        surveyId = surveyId,
                        pathname = "/survey",
                        deviceType = "desktop",
                        rating = rating,
                        text = "dårlig",
                        startedAt = time.minusSeconds(30),
                        submittedAt = time,
                    ),
                    opprettet = time,
                )
            }

            val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            val body = response.bodyAsText()
            if (response.status != HttpStatusCode.OK) {
                println("Unexpected status=${response.status}. Body=$body")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(body)
            stats.totalCount shouldBe 5
            stats.privacy.shouldBeNull()

            val ratingField = stats.fieldStats.first { it.fieldId == "svar" }
            ratingField.fieldType shouldBe FieldType.RATING
            val ratingStats = ratingField.stats as FieldStats.Rating
            ratingStats.average shouldBe (3.0 plusOrMinus 0.0001)
            ratingStats.distribution["1"] shouldBe 1
            ratingStats.distribution["5"] shouldBe 1

            val textField = stats.fieldStats.first { it.fieldId == "feedback" }
            textField.fieldType shouldBe FieldType.TEXT
            val textStats = textField.stats as FieldStats.Text
            textStats.responseCount shouldBe 5
            textStats.responseRate shouldBe (1.0 plusOrMinus 0.0001)
        }
    }

    test("dashboard top phrase counts match feedback phrase filter totals") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-phrase-contract"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            val texts = listOf(
                "Digital søknad er vanskelig å svare på",
                "Digital søknad har vanskelig å svare flyt",
                "Digital søknaden gir vanskelig svar i skjema",
                "Anker Bjerk lager anker bjerk igjen",
                "Anker Bjerk og digital søknad dukker opp"
            )

            texts.forEachIndexed { idx, text ->
                val time = submittedAt.minusMinutes(idx.toLong())
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJson(
                        surveyId = surveyId,
                        pathname = "/survey",
                        deviceType = "desktop",
                        rating = 4,
                        text = text,
                        startedAt = time.minusSeconds(30),
                        submittedAt = time,
                    ),
                    opprettet = time,
                )
            }

            val client = createTestClient()

            val statsResponse = client.get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            statsResponse.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(statsResponse.bodyAsText())
            val textField = stats.fieldStats.first { it.fieldId == "feedback" }
            val textStats = textField.stats as FieldStats.Text
            textStats.topPhrases.isEmpty() shouldBe false

            textStats.topPhrases.forEach { phrase ->
                val encodedPhrase = "feedback:${phrase.text}".encodeURLParameter()
                val feedbackResponse = client.get(
                    "/api/v1/intern/feedback?team=$team&app=$app&surveyId=$surveyId&hasText=true&size=200&phrase=$encodedPhrase"
                ) {
                    header(HttpHeaders.Authorization, "Bearer test-token")
                }

                feedbackResponse.status shouldBe HttpStatusCode.OK

                val feedbackPage = Json.parseToJsonElement(feedbackResponse.bodyAsText()).jsonObject
                feedbackPage["totalElements"]?.jsonPrimitive?.content?.toInt() shouldBe phrase.count
            }
        }
    }

    test("GET /api/v1/intern/stats/dashboard preserves fieldStats question order") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-ordering"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            fun feedbackJsonWithReorderedFieldIds(
                rating: Int,
                textSecondQuestion: String,
                textThirdQuestion: String,
                startedAt: OffsetDateTime,
                submittedAt: OffsetDateTime,
            ): String {
                val payload = buildJsonObject {
                    put("schemaVersion", 1)
                    put("surveyId", surveyId)
                    put("surveyType", "rating")
                    putJsonObject("context") {
                        put("pathname", "/ordering")
                        put("deviceType", "desktop")
                    }
                    putJsonArray("answers") {
                        // Q1
                        add(
                            buildJsonObject {
                                put("fieldId", "svar")
                                put("fieldType", "RATING")
                                putJsonObject("question") { put("label", "Q1") }
                                putJsonObject("value") {
                                    put("type", "rating")
                                    put("rating", rating)
                                    put("ratingVariant", "emoji")
                                    put("ratingScale", 5)
                                }
                            }
                        )

                        // Q2 (fieldId sorts AFTER Q3 lexicographically)
                        add(
                            buildJsonObject {
                                put("fieldId", "text-z")
                                put("fieldType", "TEXT")
                                putJsonObject("question") { put("label", "Q2") }
                                putJsonObject("value") {
                                    put("type", "text")
                                    put("text", textSecondQuestion)
                                }
                            }
                        )

                        // Q3 (fieldId sorts BEFORE Q2 lexicographically)
                        add(
                            buildJsonObject {
                                put("fieldId", "text-a")
                                put("fieldType", "TEXT")
                                putJsonObject("question") { put("label", "Q3") }
                                putJsonObject("value") {
                                    put("type", "text")
                                    put("text", textThirdQuestion)
                                }
                            }
                        )
                    }
                    put("startedAt", startedAt.toInstant().toString())
                    put("submittedAt", submittedAt.toInstant().toString())
                }

                return payload.toString()
            }

            // 5 responses => NOT masked (threshold is 5)
            repeat(5) { idx ->
                val time = submittedAt.minusMinutes(idx.toLong())
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = feedbackJsonWithReorderedFieldIds(
                        rating = 5,
                        textSecondQuestion = "second-$idx",
                        textThirdQuestion = "third-$idx",
                        startedAt = time.minusSeconds(30),
                        submittedAt = time,
                    ),
                    opprettet = time,
                )
            }

            val response = createTestClient().get(
                "/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId"
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())
            stats.totalCount shouldBe 5
            stats.privacy.shouldBeNull()

            stats.fieldStats.map { it.fieldId } shouldBe listOf("svar", "text-z", "text-a")
            stats.fieldStats.map { it.label } shouldBe listOf("Q1", "Q2", "Q3")
        }
    }

    for (count in 1..4) {
        test("GET /api/v1/intern/stats/dashboard includes analytics for $count responses") {
            testApplication {
                application { testModule() }

                val team = "flex"
                val app = "spinnsyn"
                val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

                repeat(count) { idx ->
                    val time = submittedAt.minusMinutes(idx.toLong())
                    insertTestFeedbackWithJson(
                        team = team,
                        app = app,
                        feedbackJson = feedbackJson(
                            surveyId = "small-sample",
                            pathname = "/small-sample",
                            deviceType = "desktop",
                            rating = 1,
                            text = "tekst$idx",
                            startedAt = time.minusSeconds(30),
                            submittedAt = time,
                        ),
                        opprettet = time,
                    )
                }

                val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=small-sample") {
                    header(HttpHeaders.Authorization, "Bearer test-token")
                }

                response.status shouldBe HttpStatusCode.OK

                val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())
                stats.totalCount shouldBe count
                stats.privacy.shouldBeNull()
                stats.averageRating shouldBe 1.0
                stats.byRating["1"] shouldBe count
                stats.ratingByDate.values.sumOf { it.count } shouldBe count
                stats.byDevice["desktop"]?.count shouldBe count
                stats.byPathname["/small-sample"]?.count shouldBe count
                stats.lowestRatingPaths["/small-sample"]?.count shouldBe count
                stats.fieldStats.isNotEmpty() shouldBe true
            }
        }
    }

    // ============================================
    // Rating Variant Tests
    // ============================================

    test("GET /api/v1/intern/stats/dashboard handles stars rating variant (5-point scale)") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-stars"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            fun starsRatingJson(rating: Int): String {
                return buildJsonObject {
                    put("schemaVersion", 1)
                    put("surveyId", surveyId)
                    put("surveyType", "rating")
                    putJsonObject("context") {
                        put("pathname", "/stars-test")
                        put("deviceType", "desktop")
                    }
                    putJsonArray("answers") {
                        add(
                            buildJsonObject {
                                put("fieldId", "rating")
                                put("fieldType", "RATING")
                                putJsonObject("question") { put("label", "Hvordan vil du vurdere siden?") }
                                putJsonObject("value") {
                                    put("type", "rating")
                                    put("rating", rating)
                                    put("ratingVariant", "stars")
                                    put("ratingScale", 5)
                                }
                            }
                        )
                    }
                    put("submittedAt", submittedAt.toInstant().toString())
                }.toString()
            }

            // Insert 5 ratings: 1, 2, 3, 4, 5
            listOf(1, 2, 3, 4, 5).forEachIndexed { idx, rating ->
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = starsRatingJson(rating),
                    opprettet = submittedAt.plusMinutes(idx.toLong())
                )
            }

            val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 5
            stats.averageRating shouldBe (3.0 plusOrMinus 0.0001)

            // Distribution should have all 5 ratings
            stats.byRating["1"] shouldBe 1
            stats.byRating["5"] shouldBe 1
        }
    }

    test("GET /api/v1/intern/stats/dashboard handles thumbs rating variant (2-point yes/no scale)") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-thumbs"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            fun thumbsRatingJson(rating: Int): String {
                return buildJsonObject {
                    put("schemaVersion", 1)
                    put("surveyId", surveyId)
                    put("surveyType", "rating")
                    putJsonObject("context") {
                        put("pathname", "/thumbs-test")
                        put("deviceType", "mobile")
                    }
                    putJsonArray("answers") {
                        add(
                            buildJsonObject {
                                put("fieldId", "helpful")
                                put("fieldType", "RATING")
                                putJsonObject("question") { put("label", "Var dette til hjelp?") }
                                putJsonObject("value") {
                                    put("type", "rating")
                                    put("rating", rating)
                                    put("ratingVariant", "thumbs")
                                    put("ratingScale", 2)
                                }
                            }
                        )
                    }
                    put("submittedAt", submittedAt.toInstant().toString())
                }.toString()
            }

            // 3 thumbs up (2), 2 thumbs down (1)
            repeat(3) { idx ->
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = thumbsRatingJson(2), // thumbs up
                    opprettet = submittedAt.plusMinutes(idx.toLong())
                )
            }
            repeat(2) { idx ->
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = thumbsRatingJson(1), // thumbs down
                    opprettet = submittedAt.plusMinutes((3 + idx).toLong())
                )
            }

            val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 5
            // Average: (3*2 + 2*1) / 5 = 8/5 = 1.6
            stats.averageRating shouldBe (1.6 plusOrMinus 0.0001)

            // Distribution: 3 thumbs up (2), 2 thumbs down (1)
            stats.byRating["2"] shouldBe 3
            stats.byRating["1"] shouldBe 2

            // Filtering by the specific thumbs field + value should narrow results
            val filteredResponse = createTestClient().get(
                "/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId&ratingFieldId=helpful&ratingValue=2"
            ) {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            filteredResponse.status shouldBe HttpStatusCode.OK
            val filteredStats = json.decodeFromString<FeedbackStats>(filteredResponse.bodyAsText())
            filteredStats.totalCount shouldBe 3
            filteredStats.byRating["2"] shouldBe 3
            filteredStats.privacy.shouldBeNull()
        }
    }

    test("GET /api/v1/intern/stats/dashboard handles NPS rating variant (0-10 scale)") {
        testApplication {
            application { testModule() }

            val team = "flex"
            val app = "spinnsyn"
            val surveyId = "survey-nps"
            val submittedAt = OffsetDateTime.parse("2026-01-21T10:00:00+01:00")

            fun npsRatingJson(rating: Int): String {
                return buildJsonObject {
                    put("schemaVersion", 1)
                    put("surveyId", surveyId)
                    put("surveyType", "rating")
                    putJsonObject("context") {
                        put("pathname", "/nps-test")
                        put("deviceType", "desktop")
                    }
                    putJsonArray("answers") {
                        add(
                            buildJsonObject {
                                put("fieldId", "nps")
                                put("fieldType", "RATING")
                                putJsonObject("question") { put("label", "Hvor sannsynlig er det at du vil anbefale nav.no?") }
                                putJsonObject("value") {
                                    put("type", "rating")
                                    put("rating", rating)
                                    put("ratingVariant", "nps")
                                    put("ratingScale", 11)
                                }
                            }
                        )
                    }
                    put("submittedAt", submittedAt.toInstant().toString())
                }.toString()
            }

            // Insert NPS responses: detractors (0-6), passives (7-8), promoters (9-10)
            // 2 detractors (3, 5), 2 passives (7, 8), 3 promoters (9, 10, 10)
            val ratings = listOf(3, 5, 7, 8, 9, 10, 10)
            ratings.forEachIndexed { idx, rating ->
                insertTestFeedbackWithJson(
                    team = team,
                    app = app,
                    feedbackJson = npsRatingJson(rating),
                    opprettet = submittedAt.plusMinutes(idx.toLong())
                )
            }

            val response = createTestClient().get("/api/v1/intern/stats/dashboard?team=$team&app=$app&surveyId=$surveyId") {
                header(HttpHeaders.Authorization, "Bearer test-token")
            }

            response.status shouldBe HttpStatusCode.OK

            val stats = json.decodeFromString<FeedbackStats>(response.bodyAsText())

            stats.totalCount shouldBe 7
            // Average: (3+5+7+8+9+10+10) / 7 = 52/7 ≈ 7.43
            stats.averageRating shouldBe ((52.0 / 7.0) plusOrMinus 0.01)

            // Distribution should reflect all ratings
            stats.byRating["10"] shouldBe 2
            stats.byRating["9"] shouldBe 1
        }
    }
})
