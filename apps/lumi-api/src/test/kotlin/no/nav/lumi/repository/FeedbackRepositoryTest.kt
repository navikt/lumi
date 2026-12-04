package no.nav.lumi.repository

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import no.nav.lumi.TestDatabase
import no.nav.lumi.config.DatabaseHolder
import no.nav.lumi.domain.Answer
import no.nav.lumi.domain.AnswerValue
import no.nav.lumi.domain.FieldType
import no.nav.lumi.domain.FeedbackDto
import no.nav.lumi.domain.FeedbackQuery
import no.nav.lumi.domain.PhraseFilter
import no.nav.lumi.domain.Question
import no.nav.lumi.domain.SaveResult
import no.nav.lumi.domain.SpecializedSurveyFieldIds
import no.nav.lumi.domain.SubmissionContext
import no.nav.lumi.domain.StatsQuery
import no.nav.lumi.domain.SurveyType
import no.nav.lumi.insertTestFeedback
import no.nav.lumi.insertTestFeedbackWithJson
import no.nav.lumi.insertTestTheme
import java.sql.Timestamp
import java.time.Instant
import java.time.OffsetDateTime
import java.util.UUID

class FeedbackRepositoryTest : FunSpec({

    val repository = FeedbackRepository()

    beforeSpec {
        DatabaseHolder.initializeForTesting(TestDatabase.dataSource)
        TestDatabase.initialize()
    }

    beforeTest {
        TestDatabase.clearAllData()
    }

    context("save") {
        test("returns created first and duplicate with existing id for same deduplication key") {
            val feedbackJson = """
                {
                    "schemaVersion": 1,
                    "surveyId": "survey-dedup",
                    "surveyType": "rating",
                    "submittedAt": "2026-01-10T12:00:12Z",
                    "answers": [
                        {
                            "fieldId": "rating",
                            "fieldType": "RATING",
                            "question": { "label": "Hvor fornøyd er du?" },
                            "value": { "type": "rating", "rating": 4, "ratingVariant": "emoji", "ratingScale": 5 }
                        }
                    ]
                }
            """.trimIndent()

            val first = repository.save(
                feedbackJson = feedbackJson,
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "b".repeat(64)
            ) as SaveResult.Created

            val second = repository.save(
                feedbackJson = feedbackJson,
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "b".repeat(64)
            )

            second shouldBe SaveResult.Duplicate(first.id)

            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "team-test"))
            total shouldBe 1
            content.single().id shouldBe first.id
        }

        test("returns duplicate existing id even when payload differs") {
            val first = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "c".repeat(64)
            ) as SaveResult.Created

            val second = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"andre"}}]}""",
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "c".repeat(64)
            )

            second shouldBe SaveResult.Duplicate(first.id)

            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "team-test"))
            total shouldBe 1
            content.single().id shouldBe first.id
        }

        test("stores same deduplication key hash separately for different surveys and teams") {
            val first = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-a",
                app = "app-test",
                surveyId = "survey-a",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "d".repeat(64)
            ) as SaveResult.Created

            val second = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"andre"}}]}""",
                team = "team-a",
                app = "app-test",
                surveyId = "survey-b",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "d".repeat(64)
            ) as SaveResult.Created

            val third = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"tredje"}}]}""",
                team = "team-b",
                app = "app-test",
                surveyId = "survey-a",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "d".repeat(64)
            ) as SaveResult.Created

            (second.id == first.id) shouldBe false
            (third.id == first.id) shouldBe false
        }

        test("does not deduplicate when deduplication key hash is absent") {
            val first = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = null
            ) as SaveResult.Created

            val second = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = null
            ) as SaveResult.Created

            (second.id == first.id) shouldBe false

            val (_, total, _) = repository.findPaginated(FeedbackQuery(team = "team-test"))
            total shouldBe 2
        }

        test("deduplicates across apps for the same team survey and key") {
            val first = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-test",
                app = "app-a",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "f".repeat(64)
            ) as SaveResult.Created

            val second = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"andre"}}]}""",
                team = "team-test",
                app = "app-b",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "f".repeat(64)
            )

            second shouldBe SaveResult.Duplicate(first.id)

            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "team-test"))
            total shouldBe 1
            content.single().app shouldBe "app-a"
        }

        test("handles concurrent duplicate inserts without creating duplicate rows") {
            val results = coroutineScope {
                (1..8).map { index ->
                    async(Dispatchers.Default) {
                        repository.save(
                            feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"payload-$index"}}]}""",
                            team = "team-test",
                            app = "app-test",
                            surveyId = "survey-dedup",
                            definitionHash = "a".repeat(64),
                            deduplicationKeyHash = "e".repeat(64)
                        )
                    }
                }.awaitAll()
            }

            results.count { it is SaveResult.Created } shouldBe 1
            val createdId = (results.first { it is SaveResult.Created } as SaveResult.Created).id
            results.filterIsInstance<SaveResult.Duplicate>().forEach { duplicate ->
                duplicate.id shouldBe createdId
            }

            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "team-test"))
            total shouldBe 1
            content.single().id shouldBe createdId
        }

        test("finds existing id by scoped deduplication key hash") {
            val created = repository.save(
                feedbackJson = """{"answers":[{"fieldId":"q1","fieldType":"TEXT","question":{"label":"Hvorfor?"},"value":{"type":"text","text":"første"}}]}""",
                team = "team-test",
                app = "app-test",
                surveyId = "survey-dedup",
                definitionHash = "a".repeat(64),
                deduplicationKeyHash = "f".repeat(64)
            ) as SaveResult.Created

            repository.findIdByDeduplicationKeyHash(
                team = "team-test",
                surveyId = "survey-dedup",
                deduplicationKeyHash = "f".repeat(64)
            ) shouldBe created.id

            repository.findIdByDeduplicationKeyHash(
                team = "team-test",
                surveyId = "survey-other",
                deduplicationKeyHash = "f".repeat(64)
            ) shouldBe null
        }
    }

    context("findSurveyOverview") {
        test("returns surveys by app and submission bounds from one team-scoped aggregation") {
            val earliest = OffsetDateTime.parse("2025-05-01T10:00:00+02:00")
            val old = OffsetDateTime.parse("2026-06-01T10:00:00+02:00")
            val newer = OffsetDateTime.parse("2026-08-01T10:00:00+02:00")
            val latest = OffsetDateTime.parse("2026-09-01T10:00:00+02:00")
            insertTestFeedback(id = "a1", team = "flex", app = "app-a", surveyId = "survey-a", opprettet = old)
            insertTestFeedback(id = "a2", team = "flex", app = "app-a", surveyId = "survey-a", opprettet = newer)
            insertTestFeedback(id = "b1", team = "flex", app = "app-b", surveyId = "survey-b", opprettet = old)
            insertTestFeedback(id = "b2", team = "flex", app = "app-b", surveyId = "survey-a", opprettet = earliest)
            insertTestFeedback(id = "b3", team = "flex", app = "app-b", surveyId = "survey-a", opprettet = old)
            insertTestFeedback(id = "c1", team = "flex", app = "app-c", surveyId = "survey-a", opprettet = latest)
            insertTestFeedback(id = "other", team = "team-test", surveyId = "survey-a", opprettet = newer)

            val result = repository.findSurveyOverview("flex")

            result.surveysByApp shouldBe mapOf(
                "app-a" to listOf("survey-a"),
                "app-b" to listOf("survey-a", "survey-b"),
                "app-c" to listOf("survey-a"),
            )
            result.firstSubmissionBySurvey.keys shouldBe setOf("survey-a", "survey-b")
            java.time.Instant.parse(result.firstSubmissionBySurvey["survey-a"]) shouldBe earliest.toInstant()
            java.time.Instant.parse(result.firstSubmissionBySurvey["survey-b"]) shouldBe old.toInstant()
            result.lastSubmissionBySurvey.keys shouldBe setOf("survey-a", "survey-b")
            java.time.Instant.parse(result.lastSubmissionBySurvey["survey-a"]) shouldBe latest.toInstant()
            java.time.Instant.parse(result.lastSubmissionBySurvey["survey-b"]) shouldBe old.toInstant()
            result.submissionBoundsByApp shouldBe mapOf(
                "app-a" to mapOf(
                    "survey-a" to SurveySubmissionBounds(old.toInstant().toString(), newer.toInstant().toString()),
                ),
                "app-b" to mapOf(
                    "survey-a" to SurveySubmissionBounds(earliest.toInstant().toString(), old.toInstant().toString()),
                    "survey-b" to SurveySubmissionBounds(old.toInstant().toString(), old.toInstant().toString()),
                ),
                "app-c" to mapOf(
                    "survey-a" to SurveySubmissionBounds(latest.toInstant().toString(), latest.toInstant().toString()),
                ),
            )
        }

        test("returns empty maps for a team without feedback") {
            val result = repository.findSurveyOverview("nonexistent")

            result.surveysByApp shouldBe emptyMap()
            result.firstSubmissionBySurvey shouldBe emptyMap()
            result.lastSubmissionBySurvey shouldBe emptyMap()
            result.submissionBoundsByApp shouldBe emptyMap()
        }
    }

    context("findPaginated") {
        test("excludes archived surveys from the default result") {
            insertTestFeedback(id = "active", team = "flex", surveyId = "survey-active")
            insertTestFeedback(id = "archived", team = "flex", surveyId = "survey-archived")
            SurveyMetadataRepository().archive("flex", "survey-archived", "A123456")

            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "flex"))
            val (allContent, allTotal, _) = repository.findPaginated(
                FeedbackQuery(team = "flex", includeArchived = true)
            )

            total shouldBe 1
            content.map { it.id } shouldBe listOf("active")
            allTotal shouldBe 2
            allContent.map { it.id }.toSet() shouldBe setOf("active", "archived")
        }

        test("returns empty list when no feedback exists") {
            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "nonexistent"))
            
            content.shouldBeEmpty()
            total shouldBe 0
        }

        test("returns feedback filtered by team") {
            insertTestFeedback(team = "team-a", app = "app-1")
            insertTestFeedback(team = "team-b", app = "app-2")
            
            val (content, total, _) = repository.findPaginated(FeedbackQuery(team = "team-a"))
            
            content shouldHaveSize 1
            total shouldBe 1
        }

        test("returns feedback filtered by app") {
            insertTestFeedback(team = "flex", app = "spinnsyn")
            insertTestFeedback(team = "flex", app = "sykepengesoknad")
            
            val (content, _, _) = repository.findPaginated(FeedbackQuery(team = "flex", app = "spinnsyn"))
            
            content shouldHaveSize 1
            content.first().app shouldBe "spinnsyn"
        }

        test("paginates results correctly") {
            repeat(25) { i ->
                insertTestFeedback(
                    id = "feedback-$i",
                    team = "flex"
                )
            }
            
            val (page1, total, _) = repository.findPaginated(FeedbackQuery(team = "flex", page = 0, size = 10))
            val (page2, _, _) = repository.findPaginated(FeedbackQuery(team = "flex", page = 1, size = 10))
            val (page3, _, _) = repository.findPaginated(FeedbackQuery(team = "flex", page = 2, size = 10))
            
            total shouldBe 25
            page1 shouldHaveSize 10
            page2 shouldHaveSize 10
            page3 shouldHaveSize 5
        }

        test("filters by tags") {
            insertTestFeedback(id = "with-tag", team = "flex", tags = "important,bug")
            insertTestFeedback(id = "without-tag", team = "flex", tags = null)
            
            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "flex", tags = listOf("important"))
            )
            
            content shouldHaveSize 1
            content.first().id shouldBe "with-tag"
        }

        test("filters by task name (Top Tasks drill-down)") {
            val surveyId = "survey-task-filter"
            insertTestFeedbackWithJson(
                id = "task-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "schemaVersion": 1,
                        "surveyId": "$surveyId",
                        "surveyType": "topTasks",
                        "context": { "deviceType": "desktop" },
                        "answers": [
                            {
                                "fieldId": "task",
                                "fieldType": "SINGLE_CHOICE",
                                "question": {
                                    "label": "Hva skulle du gjoere?",
                                    "options": [
                                        { "id": "opt-1", "label": "Soknad" },
                                        { "id": "opt-2", "label": "Oppfolging" }
                                    ]
                                },
                                "value": { "type": "singleChoice", "selectedOptionId": "opt-1" }
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "task-no-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "schemaVersion": 1,
                        "surveyId": "$surveyId",
                        "surveyType": "topTasks",
                        "context": { "deviceType": "desktop" },
                        "answers": [
                            {
                                "fieldId": "task",
                                "fieldType": "SINGLE_CHOICE",
                                "question": {
                                    "label": "Hva skulle du gjoere?",
                                    "options": [
                                        { "id": "opt-1", "label": "Soknad" },
                                        { "id": "opt-2", "label": "Oppfolging" }
                                    ]
                                },
                                "value": { "type": "singleChoice", "selectedOptionId": "opt-2" }
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", task = "opt-1")
            )

            content shouldHaveSize 1
            content.first().id shouldBe "task-match"
        }

        test("filters by theme id and uncategorized") {
            val themeId = insertTestTheme(
                team = "team-test",
                name = "Utbetaling",
                keywords = listOf("utbetaling"),
                priority = 1,
                analysisContext = "GENERAL_FEEDBACK"
            )
            val overlappingThemeId = insertTestTheme(
                team = "team-test",
                name = "Venting",
                keywords = listOf("venter"),
                priority = 0,
                analysisContext = "GENERAL_FEEDBACK"
            )
            val multiWordThemeId = insertTestTheme(
                team = "team-test",
                name = "Venter på svar",
                keywords = listOf("venter paa"),
                priority = 0,
                analysisContext = "GENERAL_FEEDBACK"
            )

            insertTestFeedbackWithJson(
                id = "theme-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "schemaVersion": 1,
                        "surveyId": "survey-discovery",
                        "surveyType": "discovery",
                        "context": { "deviceType": "desktop" },
                        "answers": [
                            {
                                "fieldId": "task",
                                "fieldType": "TEXT",
                                "question": { "label": "Hva kom du for aa gjoere?" },
                                "value": { "type": "text", "text": "Venter paa utbetaling" }
                            }
                        ]
                    }
                """.trimIndent()
            )

            insertTestFeedbackWithJson(
                id = "theme-other",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "schemaVersion": 1,
                        "surveyId": "survey-discovery",
                        "surveyType": "discovery",
                        "context": { "deviceType": "desktop" },
                        "answers": [
                            {
                                "fieldId": "task",
                                "fieldType": "TEXT",
                                "question": { "label": "Hva kom du for aa gjoere?" },
                                "value": { "type": "text", "text": "Jeg trenger hjelp" }
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (matched, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", theme = themeId)
            )
            matched shouldHaveSize 1
            matched.first().id shouldBe "theme-match"

            val (overlappingMatch, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", theme = overlappingThemeId)
            )
            overlappingMatch shouldHaveSize 1
            overlappingMatch.first().id shouldBe "theme-match"

            val (multiWordMatch, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", theme = multiWordThemeId)
            )
            multiWordMatch shouldHaveSize 1
            multiWordMatch.first().id shouldBe "theme-match"

            val (uncategorized, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", theme = "uncategorized")
            )
            uncategorized shouldHaveSize 1
            uncategorized.first().id shouldBe "theme-other"
        }

        test("filters by query with escaped like characters") {
            insertTestFeedback(id = "match", team = "team-test", text = "foo%bar")
            insertTestFeedback(id = "no-match", team = "team-test", text = "fooXbar")

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", query = "foo%bar")
            )

            content shouldHaveSize 1
            content.first().id shouldBe "match"
        }

        test("filters by query regardless of letter case") {
            insertTestFeedback(id = "upper", team = "team-test", text = "Fant ikke SKJEMAET")
            insertTestFeedback(id = "lower", team = "team-test", text = "fant ikke skjemaet")
            insertTestFeedback(id = "other", team = "team-test", text = "Alt gikk fint")
            insertTestFeedback(id = "tagged", team = "team-test", text = "Uten treff", tags = "skjema")

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", query = "Skjema")
            )

            content.map { it.id }.toSet() shouldBe setOf("upper", "lower", "tagged")
        }

        test("query only matches free-text answers and feedback tags") {
            insertTestFeedbackWithJson(
                id = "survey-with-metadata",
                team = "team-test",
                feedbackJson = """
                    {
                      "surveyId":"survey-id",
                      "context":{"userAgent":"TestBrowser", "tags":{"variant":"segment-value"}},
                      "answers":[
                        {"fieldId":"q1","fieldType":"TEXT","question":{"label":"Question-only"},"value":{"type":"text","text":"First answer"}},
                        {"fieldId":"q2","fieldType":"TEXT","question":{"label":"Optional"},"value":{"type":"text","text":"Another answer"}},
                        {"fieldId":"q3","fieldType":"SINGLE_CHOICE","question":{"label":"Choose","options":[{"id":"option-id","label":"Option-only"}]},"value":{"type":"singleChoice","selectedOptionId":"option-id"}}
                      ]
                    }
                """.trimIndent(),
                tags = "needs-followup"
            )
            for (term in listOf("first answer", "ANOTHER ANSWER", "FOLLOWUP")) {
                val (rows, total) = repository.findPaginated(FeedbackQuery(team = "team-test", query = term))
                rows.map { it.id } shouldBe listOf("survey-with-metadata")
                total shouldBe 1
            }
            for (term in listOf("question-only", "testbrowser", "segment-value", "option-id", "option-only", "survey-id")) {
                repository.findPaginated(FeedbackQuery(team = "team-test", query = term)).second shouldBe 0L
            }
        }

        test("query search folds Norwegian letters and matches % and _ literally") {
            insertTestFeedback(id = "blabaer", team = "team-test", text = "Jeg liker blåbær")
            insertTestFeedback(id = "percent", team = "team-test", text = "Rabatt på 50% i dag")
            insertTestFeedback(id = "percent-decoy", team = "team-test", text = "Rabatt på 50 kroner i dag")
            insertTestFeedback(id = "underscore", team = "team-test", text = "Feltet heter kort_navn")
            insertTestFeedback(id = "underscore-decoy", team = "team-test", text = "Feltet heter kortXnavn")

            suspend fun search(text: String): Set<String> =
                repository.findPaginated(FeedbackQuery(team = "team-test", query = text)).first.map { it.id }.toSet()

            search("BLÅBÆR") shouldBe setOf("blabaer")
            search("50%") shouldBe setOf("percent")
            search("kort_navn") shouldBe setOf("underscore")
        }

        test("filters by deviceType") {
            insertTestFeedbackWithJson(
                id = "mobile",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-device",
                        "context": { "deviceType": "mobile" },
                        "answers": [
                            {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 4}},
                            {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Ok"}}
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "desktop",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-device",
                        "context": { "deviceType": "desktop" },
                        "answers": [
                            {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 4}},
                            {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Ok"}}
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", deviceType = "mobile")
            )

            content shouldHaveSize 1
            content.first().id shouldBe "mobile"
        }

        test("filters by date range") {
            insertTestFeedback(
                id = "in-range",
                team = "team-test",
                opprettet = OffsetDateTime.parse("2026-01-01T10:00:00Z")
            )
            insertTestFeedback(
                id = "out-range",
                team = "team-test",
                opprettet = OffsetDateTime.parse("2026-01-02T10:00:00Z")
            )
            insertTestFeedback(
                id = "before-range",
                team = "team-test",
                opprettet = OffsetDateTime.parse("2025-12-31T23:00:00Z")
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", fromDate = "2026-01-01", toDate = "2026-01-01")
            )

            content shouldHaveSize 2
            content.map { it.id }.toSet() shouldBe setOf("in-range", "before-range")
        }

        test("filters by lowRating") {
            insertTestFeedback(id = "low", team = "team-test", rating = 2)
            insertTestFeedback(id = "high", team = "team-test", rating = 4)

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", lowRating = true)
            )

            content shouldHaveSize 1
            content.first().id shouldBe "low"
        }

        test("lowRating counts only thumbs down for thumbs and keeps the NPS limit") {
            fun ratingJson(rating: Int, variant: String, scale: Int) = """
                {
                    "surveyId": "survey-$variant",
                    "answers": [
                        {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": $rating, "ratingVariant": "$variant", "ratingScale": $scale}}
                    ]
                }
            """.trimIndent()
            insertTestFeedbackWithJson(id = "thumbs-down", team = "team-test", feedbackJson = ratingJson(1, "thumbs", 2))
            insertTestFeedbackWithJson(id = "thumbs-up", team = "team-test", feedbackJson = ratingJson(2, "thumbs", 2))
            insertTestFeedbackWithJson(id = "emoji-2", team = "team-test", feedbackJson = ratingJson(2, "emoji", 5))
            insertTestFeedbackWithJson(id = "stars-3", team = "team-test", feedbackJson = ratingJson(3, "stars", 5))
            insertTestFeedbackWithJson(id = "nps-2", team = "team-test", feedbackJson = ratingJson(2, "nps", 11))
            insertTestFeedbackWithJson(id = "nps-3", team = "team-test", feedbackJson = ratingJson(3, "nps", 11))

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", lowRating = true)
            )

            content.map { it.id }.toSet() shouldBe setOf("thumbs-down", "emoji-2", "nps-2")
        }

        test("lowRating reads rating and variant from the same, first rating answer") {
            fun twoRatingsJson(first: Pair<Int, String>, second: Pair<Int, String>) = """
                {
                    "surveyId": "survey-mixed",
                    "answers": [
                        {"fieldId": "first", "fieldType": "RATING", "question": {"label": "Nyttig?"}, "value": {"type": "rating", "rating": ${first.first}, "ratingVariant": "${first.second}", "ratingScale": 5}},
                        {"fieldId": "second", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": ${second.first}, "ratingVariant": "${second.second}", "ratingScale": 5}}
                    ]
                }
            """.trimIndent()
            // Thumbs up first: a variant from the emoji answer would make 2 a low score.
            insertTestFeedbackWithJson(id = "thumbs-up-then-emoji-1", team = "team-test", feedbackJson = twoRatingsJson(2 to "thumbs", 1 to "emoji"))
            // Emoji 2 first: a variant from the thumbs answer would hide this low score.
            insertTestFeedbackWithJson(id = "emoji-2-then-thumbs-1", team = "team-test", feedbackJson = twoRatingsJson(2 to "emoji", 1 to "thumbs"))

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", lowRating = true)
            )

            content.map { it.id }.toSet() shouldBe setOf("emoji-2-then-thumbs-1")
        }

        test("filters by ratingFieldId and ratingValue") {
            insertTestFeedbackWithJson(
                id = "rating-3",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-rating",
                        "answers": [
                            {"fieldId": "rating_main", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 3}}
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "rating-1",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-rating",
                        "answers": [
                            {"fieldId": "rating_main", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 1}}
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", ratingFilters = listOf("rating_main" to 1))
            )

            content shouldHaveSize 1
            content.first().id shouldBe "rating-1"
        }

        test("filters by choiceFieldId and choiceValue for singleChoice and multiChoice") {
            insertTestFeedbackWithJson(
                id = "choice-single-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice",
                        "answers": [
                            {
                                "fieldId": "task_choice",
                                "fieldType": "SINGLE_CHOICE",
                                "question": {"label": "Hva skulle du gjøre?"},
                                "value": {"type": "singleChoice", "selectedOptionId": "opt-1"}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "choice-multi-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice",
                        "answers": [
                            {
                                "fieldId": "task_choice",
                                "fieldType": "MULTI_CHOICE",
                                "question": {"label": "Hva gjorde du?"},
                                "value": {"type": "multiChoice", "selectedOptionIds": ["opt-2", "opt-1"]}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "choice-no-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice",
                        "answers": [
                            {
                                "fieldId": "task_choice",
                                "fieldType": "SINGLE_CHOICE",
                                "question": {"label": "Hva skulle du gjøre?"},
                                "value": {"type": "singleChoice", "selectedOptionId": "opt-9"}
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", choiceFilters = listOf("task_choice" to "opt-1"))
            )

            content shouldHaveSize 2
            content.map { it.id }.toSet() shouldBe setOf("choice-single-match", "choice-multi-match")
        }

        test("returns empty result for unknown choice optionId") {
            insertTestFeedbackWithJson(
                id = "choice-single-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice",
                        "answers": [
                            {
                                "fieldId": "task_choice",
                                "fieldType": "SINGLE_CHOICE",
                                "question": {"label": "Hva skulle du gjøre?"},
                                "value": {"type": "singleChoice", "selectedOptionId": "opt-1"}
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, total, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", choiceFilters = listOf("task_choice" to "unknown-option"))
            )

            content.shouldBeEmpty()
            total shouldBe 0
        }

        test("filters by choice and rating together with AND semantics") {
            insertTestFeedbackWithJson(
                id = "match-both",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice-rating",
                        "answers": [
                            {"fieldId": "task_choice", "fieldType": "SINGLE_CHOICE", "question": {"label": "Oppgave"}, "value": {"type": "singleChoice", "selectedOptionId": "opt-1"}},
                            {"fieldId": "rating_main", "fieldType": "RATING", "question": {"label": "Hvordan gikk det?"}, "value": {"type": "rating", "rating": 1}}
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "match-choice-only",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice-rating",
                        "answers": [
                            {"fieldId": "task_choice", "fieldType": "SINGLE_CHOICE", "question": {"label": "Oppgave"}, "value": {"type": "singleChoice", "selectedOptionId": "opt-1"}},
                            {"fieldId": "rating_main", "fieldType": "RATING", "question": {"label": "Hvordan gikk det?"}, "value": {"type": "rating", "rating": 3}}
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "match-rating-only",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-choice-rating",
                        "answers": [
                            {"fieldId": "task_choice", "fieldType": "SINGLE_CHOICE", "question": {"label": "Oppgave"}, "value": {"type": "singleChoice", "selectedOptionId": "opt-2"}},
                            {"fieldId": "rating_main", "fieldType": "RATING", "question": {"label": "Hvordan gikk det?"}, "value": {"type": "rating", "rating": 1}}
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(
                    team = "team-test",
                    choiceFilters = listOf("task_choice" to "opt-1"),
                    ratingFilters = listOf("rating_main" to 1),
                )
            )

            content shouldHaveSize 1
            content.first().id shouldBe "match-both"
        }

        test("filters by phrase with same bigram pipeline as dashboard stats") {
            insertTestFeedbackWithJson(
                id = "phrase-match-1",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "feedback",
                                "fieldType": "TEXT",
                                "question": {"label": "Hvorfor?"},
                                "value": {"type": "text", "text": "Det er vanskelig å svare raskt"}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "phrase-match-2",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "feedback",
                                "fieldType": "TEXT",
                                "question": {"label": "Hvorfor?"},
                                "value": {"type": "text", "text": "Dette var vanskelige svaret å gi"}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "phrase-other-field",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "other",
                                "fieldType": "TEXT",
                                "question": {"label": "Annet?"},
                                "value": {"type": "text", "text": "Det er vanskelig å svare raskt"}
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, total, _) = repository.findPaginated(
                FeedbackQuery(
                    team = "team-test",
                    phraseFilter = PhraseFilter(fieldId = "feedback", surface = "vanskelig svare")
                )
            )

            total shouldBe 2
            content.map { it.id }.toSet() shouldBe setOf("phrase-match-1", "phrase-match-2")
        }

        test("canonical discovery phrase filter includes legacy task field") {
            insertTestFeedbackWithJson(
                id = "legacy-discovery-phrase",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "legacy-discovery",
                        "surveyType": "discovery",
                        "answers": [
                            {
                                "fieldId": "discoveredTask",
                                "fieldType": "TEXT",
                                "question": {"label": "Hva kom du for å gjøre?"},
                                "value": {"type": "text", "text": "Det er vanskelig å svare raskt"}
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, total, _) = repository.findPaginated(
                FeedbackQuery(
                    team = "team-test",
                    phraseFilter = PhraseFilter(fieldId = "task", surface = "vanskelig svare")
                )
            )

            total shouldBe 1
            content.single().id shouldBe "legacy-discovery-phrase"
        }

        test("filters by phrase before pagination and keeps tags on paged content") {
            insertTestFeedbackWithJson(
                id = "phrase-newest",
                team = "team-test",
                app = "app-test",
                tags = "alpha,beta",
                opprettet = OffsetDateTime.parse("2026-01-03T10:00:00Z"),
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "feedback",
                                "fieldType": "TEXT",
                                "question": {"label": "Hvorfor?"},
                                "value": {"type": "text", "text": "Det er vanskelig å svare raskt"}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "phrase-middle",
                team = "team-test",
                app = "app-test",
                tags = "gamma",
                opprettet = OffsetDateTime.parse("2026-01-02T10:00:00Z"),
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "feedback",
                                "fieldType": "TEXT",
                                "question": {"label": "Hvorfor?"},
                                "value": {"type": "text", "text": "Dette var vanskelige svaret å gi"}
                            }
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "phrase-oldest",
                team = "team-test",
                app = "app-test",
                tags = "delta",
                opprettet = OffsetDateTime.parse("2026-01-01T10:00:00Z"),
                feedbackJson = """
                    {
                        "surveyId": "survey-phrase",
                        "answers": [
                            {
                                "fieldId": "feedback",
                                "fieldType": "TEXT",
                                "question": {"label": "Hvorfor?"},
                                "value": {"type": "text", "text": "Det ble vanskelig å svare senere"}
                            }
                        ]
                    }
                """.trimIndent()
            )

            val (content, total, page) = repository.findPaginated(
                FeedbackQuery(
                    team = "team-test",
                    page = 1,
                    size = 1,
                    phraseFilter = PhraseFilter(fieldId = "feedback", surface = "vanskelig svare")
                )
            )

            total shouldBe 3
            page shouldBe 1
            content shouldHaveSize 1
            content.first().id shouldBe "phrase-middle"
            content.first().tags shouldBe listOf("gamma")
        }

        test("filters by segments") {
            insertTestFeedbackWithJson(
                id = "segment-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-segment",
                        "context": { "tags": { "rolle": "bruker" } },
                        "answers": [
                            {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 4}}
                        ]
                    }
                """.trimIndent()
            )
            insertTestFeedbackWithJson(
                id = "segment-no-match",
                team = "team-test",
                app = "app-test",
                feedbackJson = """
                    {
                        "surveyId": "survey-segment",
                        "context": { "tags": { "rolle": "veileder" } },
                        "answers": [
                            {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 4}}
                        ]
                    }
                """.trimIndent()
            )

            val (content, _, _) = repository.findPaginated(
                FeedbackQuery(team = "team-test", segments = listOf("rolle" to "bruker"))
            )

            content shouldHaveSize 1
            content.first().id shouldBe "segment-match"
        }
    }

    context("matchesPhraseFilter") {
        fun feedbackWithText(vararg answers: Pair<String, String>): FeedbackDto {
            return FeedbackDto(
                id = UUID.randomUUID().toString(),
                submittedAt = Instant.parse("2026-01-21T09:00:00Z").toString(),
                app = "app-test",
                surveyId = "survey-test",
                context = SubmissionContext(),
                answers = answers.map { (fieldId, text) ->
                    Answer(
                        fieldId = fieldId,
                        fieldType = FieldType.TEXT,
                        question = Question(label = fieldId),
                        value = AnswerValue.Text(text)
                    )
                }
            )
        }

        test("matches via stemming across normalized bigrams") {
            val filter = PhraseFilter(fieldId = "feedback", surface = "vanskelig svare")
            val expectedStemKey = buildPhraseStemKey(filter.surface)

            matchesPhraseFilter(
                feedbackWithText("feedback" to "Det er vanskelig å svare raskt"),
                filter.fieldId,
                expectedStemKey
            ) shouldBe true

            matchesPhraseFilter(
                feedbackWithText("feedback" to "Dette var vanskelige svaret å gi"),
                filter.fieldId,
                expectedStemKey
            ) shouldBe true
        }

        test("respects fieldId when the same phrase exists in another field") {
            val filter = PhraseFilter(fieldId = "feedback", surface = "vanskelig svare")
            val expectedStemKey = buildPhraseStemKey(filter.surface)

            matchesPhraseFilter(
                feedbackWithText("other" to "Det er vanskelig å svare raskt"),
                filter.fieldId,
                expectedStemKey
            ) shouldBe false
        }

        test("matches canonical and legacy discovery task field aliases") {
            val expectedStemKey = buildPhraseStemKey("vanskelig svare")
            val feedback = feedbackWithText(
                "discoveredTask" to "Det er vanskelig å svare raskt"
            ).copy(surveyType = SurveyType.DISCOVERY)

            matchesPhraseFilter(
                feedback,
                SpecializedSurveyFieldIds.TASK,
                expectedStemKey,
            ) shouldBe true

            matchesPhraseFilter(
                feedback.copy(surveyType = SurveyType.CUSTOM),
                SpecializedSurveyFieldIds.TASK,
                expectedStemKey,
            ) shouldBe false
        }

        test("returns false for empty text answers") {
            val filter = PhraseFilter(fieldId = "feedback", surface = "vanskelig svare")
            val expectedStemKey = buildPhraseStemKey(filter.surface)

            matchesPhraseFilter(
                feedbackWithText("feedback" to "   "),
                filter.fieldId,
                expectedStemKey
            ) shouldBe false
        }

        test("constructs the same stem key as the dashboard bigram pipeline") {
            val filter = PhraseFilter(fieldId = "feedback", surface = "vanskelige svarene")
            val expectedStemKey = buildPhraseStemKey(filter.surface)

            matchesPhraseFilter(
                feedbackWithText("feedback" to "Det er vanskelig å svare raskt"),
                filter.fieldId,
                expectedStemKey
            ) shouldBe true
        }
    }

    context("findById") {
        test("returns feedback by id") {
            val id = UUID.randomUUID().toString()
            insertTestFeedback(id = id, team = "flex", text = "Test feedback text")
            
            val feedback = repository.findById(id, "flex")
            
            feedback.shouldNotBeNull()
            feedback.id shouldBe id
        }

        test("returns null for non-existent id") {
            val feedback = repository.findById("non-existent-id", "flex")
            
            feedback.shouldBeNull()
        }
    }

    context("findAllTags") {
        test("returns empty set when no tags exist") {
            insertTestFeedback(team = "flex", tags = null)
            
            val tags = repository.findAllTags("flex")
            
            tags.shouldBeEmpty()
        }

        test("returns unique tags from all feedback") {
            insertTestFeedback(id = "1", team = "flex", tags = "bug,feature")
            insertTestFeedback(id = "2", team = "flex", tags = "bug,improvement")
            insertTestFeedback(id = "3", team = "flex", tags = "feature")
            
            val tags = repository.findAllTags("flex")
            
            tags shouldHaveSize 3
            tags shouldContain "bug"
            tags shouldContain "feature"
            tags shouldContain "improvement"
        }
    }

    context("findDistinctApps") {
        test("returns apps for specific team") {
            insertTestFeedback(team = "flex", app = "spinnsyn")
            insertTestFeedback(team = "flex", app = "sykepengesoknad")
            insertTestFeedback(team = "arbeid", app = "pam-frontend")
            
            val flexApps = repository.findDistinctApps("flex")
            flexApps shouldHaveSize 2
            flexApps shouldContain "spinnsyn"
            flexApps shouldContain "sykepengesoknad"
            
            val arbeidApps = repository.findDistinctApps("arbeid")
            arbeidApps shouldHaveSize 1
            arbeidApps shouldContain "pam-frontend"
        }
    }

    context("findSurveysByApp") {
        test("groups and sorts surveyIds per app") {
            insertTestFeedback(team = "flex", app = "app-a", surveyId = "Z")
            insertTestFeedback(team = "flex", app = "app-a", surveyId = "A")
            insertTestFeedback(team = "flex", app = "app-b", surveyId = "B")
            insertTestFeedback(team = "flex", app = "app-b", surveyId = "B")

            val surveysByApp = repository.findSurveysByApp("flex")

            surveysByApp["app-a"] shouldBe listOf("A", "Z")
            surveysByApp["app-b"] shouldBe listOf("B")
        }
    }

    context("tags operations") {
        test("addTag adds tag to existing feedback") {
            val id = UUID.randomUUID().toString()
            insertTestFeedback(id = id, tags = "existing-tag")
            
            val result = repository.addTag(id, "team-test", "new-tag")
            
            result shouldBe true
            
            // Verify through findAllTags
            val allTags = repository.findAllTags("team-test")
            allTags shouldContain "new-tag"
            allTags shouldContain "existing-tag"
        }

        test("addTag normalizes and avoids duplicates") {
            val id = UUID.randomUUID().toString()
            insertTestFeedback(id = id, tags = null)

            val first = repository.addTag(id, "team-test", "  Bug ")
            val second = repository.addTag(id, "team-test", "bug")

            first shouldBe true
            second shouldBe true

            val feedback = repository.findById(id, "team-test").shouldNotBeNull()
            feedback.tags shouldHaveSize 1
            feedback.tags.first() shouldBe "bug"
        }

        test("addTag returns false for non-existent feedback") {
            val result = repository.addTag("non-existent", "team-test", "tag")
            
            result shouldBe false
        }

        test("removeTag removes tag from feedback") {
            val id = UUID.randomUUID().toString()
            insertTestFeedback(id = id, tags = "tag1,tag2")
            
            val result = repository.removeTag(id, "team-test", "tag1")
            
            result shouldBe true
        }

        test("removeTag only affects the targeted feedback") {
            val idA = UUID.randomUUID().toString()
            val idB = UUID.randomUUID().toString()
            insertTestFeedback(id = idA, tags = "shared")
            insertTestFeedback(id = idB, tags = "shared")

            val result = repository.removeTag(idA, "team-test", "shared")

            result shouldBe true

            val feedbackA = repository.findById(idA, "team-test").shouldNotBeNull()
            val feedbackB = repository.findById(idB, "team-test").shouldNotBeNull()
            feedbackA.tags.shouldBeEmpty()
            feedbackB.tags shouldContain "shared"
        }
    }

    context("updateJson") {
        test("updates feedback JSON") {
            val id = UUID.randomUUID().toString()
            insertTestFeedback(id = id, text = "Old text")
            
            val newJson = """{"surveyId": "test", "answers": []}"""
            val result = repository.updateJson(id, "team-test", newJson)
            
            result shouldBe true
            val feedback = repository.findById(id, "team-test")
            feedback.shouldNotBeNull()
        }
    }

        context("findContextTagsForSurvey") {
                fun insertTestFeedbackWithJson(
                        id: String = UUID.randomUUID().toString(),
                        team: String = "team-test",
                        app: String = "app-test",
                        feedbackJson: String,
                        opprettet: Timestamp = Timestamp.from(Instant.now()),
                ) {
                        TestDatabase.dataSource.connection.use { conn ->
                                conn.prepareStatement(
                                        """
                                        INSERT INTO feedback (id, opprettet, feedback_json, team, app)
                                        VALUES (?, ?, ?::jsonb, ?, ?)
                                        """.trimIndent()
                                ).use { stmt ->
                                        stmt.setString(1, id)
                                        stmt.setObject(2, opprettet)
                                        stmt.setString(3, feedbackJson)
                                        stmt.setString(4, team)
                                        stmt.setString(5, app)
                                        stmt.executeUpdate()
                                }
                                conn.commit()
                        }
                }

                test("honors segments/date/device/hasText/lowRating") {
                        val surveyId = "survey-ctx-filters-repo-1"
                        val tsInRange = Timestamp.from(Instant.parse("2026-01-01T12:00:00Z"))
                        val tsOutOfRange = Timestamp.from(Instant.parse("2026-01-02T12:00:00Z"))

                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "mobile",
                                                "tags": {"abTest": "A"}
                                            },
                                            "answers": [
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Bra nok"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        // Wrong segment
                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "mobile",
                                                "tags": {"abTest": "B"}
                                            },
                                            "answers": [
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Ulik segment"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        // Out of date range
                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsOutOfRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "mobile",
                                                "tags": {"abTest": "A"}
                                            },
                                            "answers": [
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Utenfor"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        // Wrong device and no text
                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "desktop",
                                                "tags": {"abTest": "A"}
                                            },
                                            "answers": [
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": ""}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        val result = repository.findContextTagsForSurvey(
                                surveyId = surveyId,
                                team = "team-test",
                                segments = listOf("abTest" to "A"),
                                fromDate = "2026-01-01",
                                toDate = "2026-01-01",
                                deviceType = "mobile",
                                hasText = true,
                                lowRating = true,
                        )

                        result.keys shouldContain "abTest"
                        val values = result["abTest"].shouldNotBeNull()
                        values shouldHaveSize 1
                        values.first().value shouldBe "A"
                        values.first().count shouldBe 1
                }

                test("lowRating counts only thumbs down for thumbs") {
                        val surveyId = "survey-ctx-thumbs"
                        fun thumbsJson(rating: Int, group: String) = """
                                {
                                    "surveyId": "$surveyId",
                                    "context": {"tags": {"gruppe": "$group"}},
                                    "answers": [
                                        {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Nyttig?"}, "value": {"type": "rating", "rating": $rating, "ratingVariant": "thumbs", "ratingScale": 2}}
                                    ]
                                }
                        """.trimIndent()
                        insertTestFeedbackWithJson(feedbackJson = thumbsJson(1, "ned"))
                        insertTestFeedbackWithJson(feedbackJson = thumbsJson(2, "opp"))

                        val result = repository.findContextTagsForSurvey(
                                surveyId = surveyId,
                                team = "team-test",
                                lowRating = true,
                        )

                        result["gruppe"].shouldNotBeNull().map { it.value } shouldBe listOf("ned")
                }

                test("filters by task when task is set") {
                        val surveyId = "survey-ctx-task-1"
                        val tsInRange = Timestamp.from(Instant.parse("2026-01-01T12:00:00Z"))

                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "mobile",
                                                "tags": {"k": "v"}
                                            },
                                            "answers": [
                                                {
                                                    "fieldId": "task",
                                                    "fieldType": "SINGLE_CHOICE",
                                                    "question": {
                                                        "label": "Hva skulle du gjoere?",
                                                        "options": [
                                                            { "id": "opt-1", "label": "Soknad" },
                                                            { "id": "opt-2", "label": "Oppfolging" }
                                                        ]
                                                    },
                                                    "value": { "type": "singleChoice", "selectedOptionId": "opt-1" }
                                                },
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Bra nok"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "desktop",
                                                "tags": {"k": "v"}
                                            },
                                            "answers": [
                                                {
                                                    "fieldId": "task",
                                                    "fieldType": "SINGLE_CHOICE",
                                                    "question": {
                                                        "label": "Hva skulle du gjoere?",
                                                        "options": [
                                                            { "id": "opt-1", "label": "Soknad" },
                                                            { "id": "opt-2", "label": "Oppfolging" }
                                                        ]
                                                    },
                                                    "value": { "type": "singleChoice", "selectedOptionId": "opt-1" }
                                                },
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Bra nok"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        insertTestFeedbackWithJson(
                                team = "team-test",
                                app = "app-test",
                                opprettet = tsInRange,
                                feedbackJson = """
                                        {
                                            "surveyId": "$surveyId",
                                            "context": {
                                                "deviceType": "mobile",
                                                "tags": {"k": "v"}
                                            },
                                            "answers": [
                                                {
                                                    "fieldId": "task",
                                                    "fieldType": "SINGLE_CHOICE",
                                                    "question": {
                                                        "label": "Hva skulle du gjoere?",
                                                        "options": [
                                                            { "id": "opt-1", "label": "Soknad" },
                                                            { "id": "opt-2", "label": "Oppfolging" }
                                                        ]
                                                    },
                                                    "value": { "type": "singleChoice", "selectedOptionId": "opt-2" }
                                                },
                                                {"fieldId": "rating", "fieldType": "RATING", "question": {"label": "Hvordan?"}, "value": {"type": "rating", "rating": 2}},
                                                {"fieldId": "text", "fieldType": "TEXT", "question": {"label": "Hvorfor?"}, "value": {"type": "text", "text": "Bra nok"}}
                                            ]
                                        }
                                """.trimIndent(),
                        )

                        val result = repository.findContextTagsForSurvey(
                                surveyId = surveyId,
                                team = "team-test",
                                task = "opt-2",
                                segments = listOf("k" to "v"),
                                deviceType = "mobile",
                                hasText = true,
                                lowRating = true,
                        )

                        result.keys shouldContain "k"
                        val values = result["k"].shouldNotBeNull()
                        values shouldHaveSize 1
                        values.first().value shouldBe "v"
                        values.first().count shouldBe 1
                }
        }


})
