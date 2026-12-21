package no.nav.lumi.repository

import no.nav.lumi.domain.BigQuerySurvey
import org.jetbrains.exposed.v1.core.IntegerColumnType
import org.jetbrains.exposed.v1.core.VarCharColumnType
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionManager

/**
 * A conditional field can be present even when nobody has answered it. Only trust definitions
 * matching a submitted version. Older responses without a matching definition carry field types
 * in the answers. No answer values leave the database.
 */
internal suspend fun BigQueryExportRepository.freeTextEligibleSurveys(
    team: String,
    retentionMonths: Int,
): List<BigQuerySurvey> = dbQuery {
    val sql = """
        SELECT DISTINCT v.app, v.survey_id
        FROM (
            SELECT o.team, o.app, o.survey_id, o.definition_hash, o.flow_hash, o.has_source_id_mismatch,
                   (COALESCE(c.definition, d.definition) -> 'fields') @> '[{"fieldType":"TEXT"}]'::jsonb AS has_text,
                   (statement_timestamp() AT TIME ZONE 'UTC' - make_interval(months => ?)) AT TIME ZONE 'UTC' AS cutoff,
                   o.last_submission_at
            FROM analysis_control.analysis_source_contract_observations o
            LEFT JOIN analysis_control.analysis_source_contracts c
                   USING (team, app, survey_id, definition_hash, flow_hash)
            LEFT JOIN survey_definitions d
                   ON d.team = o.team AND d.survey_id = o.survey_id AND d.definition_hash = o.definition_hash
            WHERE o.team = ?
        ) v
        WHERE v.last_submission_at >= v.cutoff
          AND CASE
                WHEN v.has_text IS NOT NULL AND NOT v.has_source_id_mismatch THEN v.has_text
                ELSE EXISTS (
                    SELECT 1 FROM feedback f
                    WHERE f.team = v.team AND f.app = v.app
                      AND COALESCE(f.survey_id, f.feedback_json ->> 'surveyId') = v.survey_id
                      AND COALESCE(NULLIF(f.feedback_json ->> 'surveyId', ''), f.survey_id) = v.survey_id
                      AND f.definition_hash IS NOT DISTINCT FROM v.definition_hash
                      AND f.flow_hash IS NOT DISTINCT FROM v.flow_hash
                      AND f.opprettet >= v.cutoff
                      AND COALESCE(v.has_text, (f.feedback_json -> 'answers') @> '[{"fieldType":"TEXT"}]'::jsonb)
                )
              END
        ORDER BY v.app, v.survey_id
    """.trimIndent()

    val args = listOf(IntegerColumnType() to retentionMonths, VarCharColumnType() to team)
    TransactionManager.current().exec(sql, args) { rows ->
        buildList {
            while (rows.next()) {
                val app = rows.getString("app") ?: continue
                val surveyId = rows.getString("survey_id") ?: continue
                val survey = BigQuerySurvey(app, surveyId)
                if (survey.isValid()) add(survey)
            }
        }
    }.orEmpty()
}
