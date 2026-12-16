package no.nav.lumi.service

import no.nav.lumi.config.exception.ApiErrorException
import no.nav.lumi.domain.DefinitionChange
import no.nav.lumi.domain.DefinitionDiff
import no.nav.lumi.domain.FeedbackSubmissionV1
import no.nav.lumi.domain.SurveyDefinition
import no.nav.lumi.domain.SurveyIdChange
import no.nav.lumi.domain.SurveyIdCheck
import no.nav.lumi.domain.computeHash
import no.nav.lumi.domain.diff
import no.nav.lumi.domain.mergeWith
import no.nav.lumi.domain.withMissingMaxSelectionsFrom
import no.nav.lumi.repository.StoredSurveyDefinition
import no.nav.lumi.repository.SurveyDefinitionRepository
import no.nav.lumi.repository.SurveyDefinitionSource
import no.nav.lumi.validation.SurveyDefinitionValidator
import java.time.Instant

data class RegistrationResult(
    val surveyId: String,
    val definitionHash: String
)

class SurveyDefinitionService(
    private val repository: SurveyDefinitionRepository = SurveyDefinitionRepository()
) {
    internal fun recordStoredSubmissionInCurrentTransaction(team: String, surveyId: String) {
        repository.recordStoredSubmissionInCurrentTransaction(team, surveyId)
    }

    suspend fun registerOrValidate(team: String, submission: FeedbackSubmissionV1): RegistrationResult {
        return registerOrValidate(
            team = team,
            submission = submission,
            incomingDefinition = SurveyDefinition.fromSubmission(submission),
            allowDefinitionExpansion = true,
            incomingSource = SurveyDefinitionSource.AUTO,
            findStored = repository::findByTeamAndSurveyId,
            insertDefinition = repository::insertIfUnderLimit,
            updateDefinition = repository::updateDefinitionIfHashMatches
        )
    }

    suspend fun registerOrValidateV2(
        team: String,
        submission: FeedbackSubmissionV1,
        definition: SurveyDefinition
    ): RegistrationResult {
        return registerOrValidate(
            team = team,
            submission = submission,
            incomingDefinition = definition,
            allowDefinitionExpansion = false,
            incomingSource = SurveyDefinitionSource.API,
            findStored = repository::findByTeamAndSurveyId,
            insertDefinition = repository::insertApiDefinitionIfUnderLimit,
            updateDefinition = repository::updateApiDefinitionIfHashMatches
        )
    }

    internal suspend fun registerOrValidateInCurrentTransaction(
        team: String,
        submission: FeedbackSubmissionV1
    ): RegistrationResult {
        return registerOrValidate(
            team = team,
            submission = submission,
            incomingDefinition = SurveyDefinition.fromSubmission(submission),
            allowDefinitionExpansion = true,
            incomingSource = SurveyDefinitionSource.AUTO,
            findStored = repository::findByTeamAndSurveyIdInCurrentTransaction,
            insertDefinition = { team, definition, definitionHash, maxDefinitions ->
                repository.insertIfUnderLimitInCurrentTransaction(team, definition, definitionHash, maxDefinitions)
            },
            updateDefinition = { team, surveyId, expectedHash, definition, newHash ->
                repository.updateDefinitionIfHashMatchesInCurrentTransaction(
                    team,
                    surveyId,
                    expectedHash,
                    definition,
                    newHash
                )
            }
        )
    }

    internal suspend fun registerOrValidateV2InCurrentTransaction(
        team: String,
        submission: FeedbackSubmissionV1,
        definition: SurveyDefinition
    ): RegistrationResult {
        return registerOrValidate(
            team = team,
            submission = submission,
            incomingDefinition = definition,
            allowDefinitionExpansion = false,
            incomingSource = SurveyDefinitionSource.API,
            findStored = repository::findByTeamAndSurveyIdInCurrentTransaction,
            insertDefinition = repository::insertApiDefinitionIfUnderLimitInCurrentTransaction,
            updateDefinition = repository::updateApiDefinitionIfHashMatchesInCurrentTransaction
        )
    }

    private suspend fun registerOrValidate(
        team: String,
        submission: FeedbackSubmissionV1,
        incomingDefinition: SurveyDefinition,
        allowDefinitionExpansion: Boolean,
        incomingSource: String,
        findStored: suspend (String, String) -> StoredSurveyDefinition?,
        insertDefinition: suspend (String, SurveyDefinition, String, Int) -> Int,
        updateDefinition: suspend (String, String, String, SurveyDefinition, String) -> Boolean
    ): RegistrationResult {
        validateDefinitionConsistency(incomingDefinition)
        validateAnswersAgainstIncomingDefinition(incomingDefinition, submission)
        val incomingHash = incomingDefinition.computeHash()

        repeat(MAX_REGISTRATION_ATTEMPTS) {
            val stored = findStored(team, submission.surveyId)
            if (stored != null) {
                when (
                    val result = handleExistingDefinition(
                        team = team,
                        stored = stored,
                        incomingDefinition = incomingDefinition,
                        allowDefinitionExpansion = allowDefinitionExpansion,
                        incomingSource = incomingSource,
                        updateDefinition = updateDefinition
                    )
                ) {
                    is ExistingDefinitionResult.Resolved -> return result.registrationResult
                    ExistingDefinitionResult.Retry -> return@repeat
                }
            }

            val insertedCount = insertDefinition(
                team,
                incomingDefinition,
                incomingHash,
                MAX_DEFINITIONS_PER_TEAM
            )

            if (insertedCount == 1) {
                return RegistrationResult(submission.surveyId, incomingHash)
            }

            val existingAfterRace = findStored(team, submission.surveyId)
            if (existingAfterRace == null) {
                throw ApiErrorException.TooManyRequestsException(
                    "Definition limit exceeded for team=$team (max=$MAX_DEFINITIONS_PER_TEAM)"
                )
            }

            when (
                val result = handleExistingDefinition(
                    team = team,
                    stored = existingAfterRace,
                    incomingDefinition = incomingDefinition,
                    allowDefinitionExpansion = allowDefinitionExpansion,
                    incomingSource = incomingSource,
                    updateDefinition = updateDefinition
                )
            ) {
                is ExistingDefinitionResult.Resolved -> return result.registrationResult
                ExistingDefinitionResult.Retry -> return@repeat
            }
        }

        throw ApiErrorException.InternalServerErrorException(
            "Failed to register survey definition for surveyId=${submission.surveyId} after retrying concurrent updates"
        )
    }

    /**
     * Validate the first submission's answers against its own derived definition.
     * Prevents a malformed first payload from persisting invalid feedback data
     * (e.g., SINGLE_CHOICE answer with selectedOptionId not in options).
     */
    private fun validateAnswersAgainstIncomingDefinition(
        definition: SurveyDefinition,
        submission: FeedbackSubmissionV1
    ) {
        SurveyDefinitionValidator.validateAnswersAgainstDefinition(
            definition = definition,
            answers = submission.answers,
            surveyId = definition.surveyId
        )
    }

    /** Check the saved draft without registering, updating or reviving a definition. */
    suspend fun checkSurveyId(team: String, draftVersion: Long, incoming: SurveyDefinition): SurveyIdCheck {
        val stored = repository.findByTeamAndSurveyId(team, incoming.surveyId)
            ?: return SurveyIdCheck(draftVersion, registered = false, changes = emptyList())
        if (stored.definition == null) {
            check(stored.retiredAt != null) { "Missing active survey definition" }
            val changes = if (stored.definitionHash == incoming.computeHash()) {
                emptyList()
            } else {
                listOf(SurveyIdChange(DefinitionChange.RETIRED))
            }
            return SurveyIdCheck(draftVersion, registered = true, changes = changes)
        }

        val conflict = stored.compareV2(incoming).conflict
        // Only return identifiers that already appear in the draft, never stored option values.
        val changes = buildList {
            if (conflict == null) return@buildList
            if (stored.source != SurveyDefinitionSource.AUTO) {
                conflict.addedFields.forEach { add(SurveyIdChange(DefinitionChange.ADDED, it)) }
            }
            if (conflict.removedFields.isNotEmpty()) add(SurveyIdChange(DefinitionChange.REMOVED))
            for (field in conflict.changedFields) {
                for (reason in field.reasons) {
                    val id = field.fieldId.takeUnless { reason == DefinitionChange.SURVEY_TYPE }
                    add(SurveyIdChange(reason, id))
                }
            }
        }
        return SurveyIdCheck(draftVersion, registered = true, changes = changes)
    }

    private data class V2Comparison(val definition: SurveyDefinition, val conflict: DefinitionDiff?)

    /** A partial v1 definition may gain fields when the first complete v2 definition arrives. */
    private fun StoredSurveyDefinition.compareV2(incoming: SurveyDefinition): V2Comparison {
        val current = requireNotNull(definition)
        val baseline = if (mayFillMissingMaxSelections()) current.withMissingMaxSelectionsFrom(incoming) else current
        val changes = diff(baseline, incoming)
        val conflict = changes.changedFields.isNotEmpty() || changes.removedFields.isNotEmpty() ||
            (source != SurveyDefinitionSource.AUTO && changes.addedFields.isNotEmpty())
        return V2Comparison(baseline, changes.takeIf { conflict })
    }

    private suspend fun handleExistingDefinition(
        team: String,
        stored: StoredSurveyDefinition,
        incomingDefinition: SurveyDefinition,
        allowDefinitionExpansion: Boolean,
        incomingSource: String,
        updateDefinition: suspend (String, String, String, SurveyDefinition, String) -> Boolean
    ): ExistingDefinitionResult {
        val storedDefinition = stored.definition
        if (storedDefinition == null) {
            if (stored.retiredAt == null) {
                throw ApiErrorException.InternalServerErrorException(
                    "Survey definition is missing without being retired for surveyId=${stored.surveyId}"
                )
            }
            if (incomingSource == SurveyDefinitionSource.AUTO) {
                throw ApiErrorException.DefinitionConflictException(
                    team = team,
                    surveyId = stored.surveyId,
                    errorMessage = "Survey definition for surveyId=${stored.surveyId} has been retired. " +
                        "Upgrade to schemaVersion 2 with the complete original definition, or use a new surveyId."
                )
            }

            val incomingHash = incomingDefinition.computeHash()
            if (incomingHash != stored.definitionHash) {
                throw ApiErrorException.DefinitionConflictException(
                    team = team,
                    surveyId = stored.surveyId,
                    errorMessage = "Survey definition conflict for retired surveyId=${stored.surveyId}. " +
                        "Use the complete original definition or a new surveyId."
                )
            }

            val updated = updateDefinition(
                team,
                stored.surveyId,
                stored.definitionHash,
                incomingDefinition,
                incomingHash,
            )
            return if (updated) {
                ExistingDefinitionResult.Resolved(RegistrationResult(stored.surveyId, incomingHash))
            } else {
                ExistingDefinitionResult.Retry
            }
        }

        if (!allowDefinitionExpansion) {
            val (enrichedStoredDefinition, conflict) = stored.compareV2(incomingDefinition)
            if (conflict != null) {
                throwDefinitionConflict(team, stored.surveyId, conflict, redactIdentifiers = true)
            }
            if (stored.source == SurveyDefinitionSource.AUTO) {
                val incomingHash = incomingDefinition.computeHash()
                val updated = updateDefinition(team, stored.surveyId, stored.definitionHash, incomingDefinition, incomingHash)
                return if (updated) {
                    ExistingDefinitionResult.Resolved(
                        RegistrationResult(stored.surveyId, incomingHash)
                    )
                } else {
                    ExistingDefinitionResult.Retry
                }
            }

            if (enrichedStoredDefinition !== storedDefinition) {
                val enrichedHash = enrichedStoredDefinition.computeHash()
                val updated = updateDefinition(
                    team,
                    stored.surveyId,
                    stored.definitionHash,
                    enrichedStoredDefinition,
                    enrichedHash,
                )
                return if (updated) {
                    ExistingDefinitionResult.Resolved(
                        RegistrationResult(stored.surveyId, enrichedHash)
                    )
                } else {
                    ExistingDefinitionResult.Retry
                }
            }

            return ExistingDefinitionResult.Resolved(
                RegistrationResult(stored.surveyId, stored.definitionHash)
            )
        }

        if (stored.source == SurveyDefinitionSource.API) {
            val definitionDiff = diff(storedDefinition, incomingDefinition)
            if (definitionDiff.changedFields.isNotEmpty() || definitionDiff.addedFields.isNotEmpty()) {
                throwDefinitionConflict(team, stored.surveyId, definitionDiff)
            }

            return ExistingDefinitionResult.Resolved(
                RegistrationResult(stored.surveyId, stored.definitionHash)
            )
        }

        val mergedDefinition = storedDefinition.mergeWith(incomingDefinition)
        val definitionDiff = diff(storedDefinition, mergedDefinition)
        if (definitionDiff.changedFields.isNotEmpty()) {
            throwDefinitionConflict(team, stored.surveyId, definitionDiff)
        }

        if (definitionDiff.addedFields.isEmpty()) {
            return ExistingDefinitionResult.Resolved(
                RegistrationResult(stored.surveyId, stored.definitionHash)
            )
        }

        val mergedHash = mergedDefinition.computeHash()
        if (mergedHash == stored.definitionHash) {
            return ExistingDefinitionResult.Resolved(
                RegistrationResult(stored.surveyId, stored.definitionHash)
            )
        }

        val updated = updateDefinition(team, stored.surveyId, stored.definitionHash, mergedDefinition, mergedHash)

        return if (updated) {
            ExistingDefinitionResult.Resolved(
                RegistrationResult(stored.surveyId, mergedHash)
            )
        } else {
            ExistingDefinitionResult.Retry
        }
    }

    /**
     * Validate structural consistency of a definition before first registration.
     * Prevents a malformed first submission from permanently locking an invalid structure.
     */
    private fun validateDefinitionConsistency(definition: SurveyDefinition) {
        SurveyDefinitionValidator.validateDefinition(definition)
    }

    private fun throwDefinitionConflict(
        team: String,
        surveyId: String,
        definitionDiff: DefinitionDiff,
        redactIdentifiers: Boolean = false
    ): Nothing {
        throw ApiErrorException.DefinitionConflictException(
            team = team,
            surveyId = surveyId,
            errorMessage = "Survey definition conflict for surveyId=$surveyId: ${
                if (redactIdentifiers) definitionDiff.describeRedacted() else definitionDiff.describe()
            }. Use a new surveyId for structural changes."
        )
    }

    /**
     * Automatically registered definitions come from v1 submissions, which never
     * carry maxSelections. Widget 2.1.0 and the V2 contract with maxSelections
     * shipped together, so an api definition last written before the contract
     * deploy lacks a limit by accident and is filled in once. After that, a
     * missing limit counts as deliberate, and adding one is a structural change.
     * Widgets 1.0.0–2.0.x also omit the limit; an app that registered a survey
     * with them after the deploy gets 409 when it upgrades.
     */
    private fun StoredSurveyDefinition.mayFillMissingMaxSelections(): Boolean =
        source == SurveyDefinitionSource.AUTO || updatedAt < MAX_SELECTIONS_CONTRACT_DEPLOYED_AT

    private sealed interface ExistingDefinitionResult {
        data class Resolved(val registrationResult: RegistrationResult) : ExistingDefinitionResult
        data object Retry : ExistingDefinitionResult
    }

    private companion object {
        const val MAX_DEFINITIONS_PER_TEAM = 500
        const val MAX_REGISTRATION_ATTEMPTS = 5

        // When the production deploy that added maxSelections to the V2 contract finished.
        val MAX_SELECTIONS_CONTRACT_DEPLOYED_AT: Instant = Instant.parse("2026-08-20T18:36:26Z")
    }
}
