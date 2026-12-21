-- NULL includes all current and future surveys. Otherwise the team selects pairs of app and survey ID.
ALTER TABLE bigquery_export.destinations
    ADD COLUMN selected_surveys JSONB,
    ADD COLUMN include_free_text_in_answers BOOLEAN NOT NULL DEFAULT FALSE,
    ADD CONSTRAINT bigquery_export_destinations_selected_surveys
        CHECK (selected_surveys IS NULL OR
               (jsonb_typeof(selected_surveys) = 'array' AND jsonb_array_length(selected_surveys) > 0));

-- Consent for a separate table does not cover text alongside the other answers.
-- Keep the old column during rollout, but only the new column can enable text in svarverdier.
UPDATE bigquery_export.destinations
SET include_free_text = FALSE,
    run_requested_at = CASE WHEN stop_requested_at IS NULL THEN COALESCE(run_requested_at, clock_timestamp()) END;
