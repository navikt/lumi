package no.nav.lumi.repository

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldContainExactly
import no.nav.lumi.TestDatabase
import no.nav.lumi.domain.BigQuerySurvey
import no.nav.lumi.insertTestFeedbackWithJson
import java.time.OffsetDateTime

class BigQueryFreeTextCatalogTest : FunSpec({
    beforeSpec { TestDatabase.initialize() }
    beforeTest { TestDatabase.clearAllData() }

    val repository = BigQueryExportRepository(dataSourceProvider = { TestDatabase.dataSource })

    test("recognizes unanswered text fields only for observed versions of the same survey") {
        TestDatabase.dataSource.connection.use { connection ->
            connection.createStatement().use { statement ->
                statement.execute(
                    """
                    INSERT INTO analysis_control.analysis_source_contracts
                        (team, app, survey_id, definition_hash, flow_hash, definition, flow_definition)
                    VALUES ('t', 'web', 'pulse', repeat('a', 64), repeat('b', 64),
                            '{"fields":[{"fieldId":"why","fieldType":"TEXT"}]}',
                            '{"schemaVersion":1,"evaluatorVersion":"visible-if-v1","fields":[{"fieldId":"why"}]}')
                    """.trimIndent(),
                )
                statement.execute(
                    """
                    INSERT INTO survey_definitions (team, survey_id, definition_hash, definition)
                    VALUES ('t', 'form', repeat('c', 64), '{"fields":[{"fieldType":"TEXT"}]}')
                    """.trimIndent(),
                )
                statement.execute(
                    """
                    INSERT INTO feedback (id, opprettet, team, app, survey_id, definition_hash, flow_hash, feedback_json)
                    VALUES ('1', now(), 't', 'web', 'pulse', repeat('a', 64), repeat('b', 64), '{"surveyId":"pulse","answers":[]}'),
                           ('2', now(), 't', 'mobile', 'pulse', repeat('d', 64), NULL, '{"surveyId":"pulse","answers":[]}'),
                           ('3', now(), 't', 'web', 'form', repeat('c', 64), NULL, '{"surveyId":"form","answers":[]}'),
                           ('4', now(), 't', 'mobile', 'form', repeat('d', 64), NULL, '{"surveyId":"form","answers":[]}'),
                           ('5', now(), 't', 'web', 'form', repeat('c', 64), NULL, '{"surveyId":"other","answers":[]}')
                    """.trimIndent(),
                )
            }
            connection.commit()
        }

        repository.freeTextEligibleSurveys("t", 12) shouldContainExactly listOf(
            BigQuerySurvey("web", "form"),
            BigQuerySurvey("web", "pulse"),
        )
    }

    test("legacy text fields are scoped to current responses, app and team") {
        val text = """{"surveyId":"survey","answers":[{"fieldType":"TEXT","value":{"type":"text","text":"test"}}]}"""
        val rating = """{"surveyId":"survey","answers":[{"fieldType":"RATING"}]}"""
        insertTestFeedbackWithJson("a", "t", "app", text)
        insertTestFeedbackWithJson("b", "t", "app", text)
        insertTestFeedbackWithJson("c", "t", "other", rating)
        insertTestFeedbackWithJson("d", "other-team", "other", text)
        insertTestFeedbackWithJson("e", "t", "expired", text, opprettet = OffsetDateTime.now().minusMonths(13))
        insertTestFeedbackWithJson("f", "t", "invalid", text.replace("survey\"", "invalid\\nname\""))

        repository.freeTextEligibleSurveys("t", 12) shouldContainExactly listOf(BigQuerySurvey("app", "survey"))
        repository.freeTextEligibleSurveys("t", 14) shouldContainExactly listOf(
            BigQuerySurvey("app", "survey"),
            BigQuerySurvey("expired", "survey"),
        )
        repository.freeTextEligibleSurveys("empty", 12) shouldContainExactly emptyList<BigQuerySurvey>()
    }
})
