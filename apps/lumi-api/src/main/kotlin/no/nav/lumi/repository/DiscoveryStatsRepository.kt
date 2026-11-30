package no.nav.lumi.repository

import no.nav.lumi.domain.FeedbackDto
import no.nav.lumi.domain.StatsQuery
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.andWhere
import org.jetbrains.exposed.v1.jdbc.selectAll

/**
 * Repository for Discovery survey data access.
 * Handles database queries for discovery feedback data.
 */
class DiscoveryStatsRepository {

    /**
     * Fetch all discovery survey feedback for the given query parameters.
     * Returns FeedbackDto list for further processing by the service layer.
     */
    suspend fun getDiscoveryFeedback(query: StatsQuery): List<FeedbackDto> {
        val records = dbQuery {
            val dbQuery = FeedbackTable.selectAll()
            applyStatsFilters(dbQuery, query)
            dbQuery.andWhere {
                JsonExtract(FeedbackTable.feedbackJson, listOf("surveyType")) eq "discovery"
            }

            dbQuery
                .orderBy(FeedbackTable.opprettet to SortOrder.DESC)
                .materializeFeedbackForAnalysis()
        }

        return records.map { it.toDto() }
    }
}
