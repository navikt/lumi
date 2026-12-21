-- Free text requires consent for each (app, survey ID) pair, even when exporting all surveys.
ALTER TABLE bigquery_export.destinations
    ADD COLUMN free_text_surveys JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT bigquery_export_destinations_free_text_surveys
        CHECK (jsonb_typeof(free_text_surveys) = 'array'
            AND jsonb_array_length(free_text_surveys) <= 200
            AND (selected_surveys IS NULL OR selected_surveys @> free_text_surveys));

-- Never turn a global opt-in into a list of survey permissions. Discard the result of any
-- in-flight run using the old permission and refresh only the affected active destinations.
UPDATE bigquery_export.destinations
SET include_free_text = FALSE,
    include_free_text_in_answers = FALSE,
    last_run_started_at = NULL,
    last_run_finished_at = NULL,
    last_run_status = NULL,
    last_run_error_code = NULL,
    consecutive_failures = 0,
    run_requested_at = CASE WHEN stop_requested_at IS NULL THEN COALESCE(run_requested_at, clock_timestamp()) END
WHERE include_free_text_in_answers OR include_free_text;

-- Older replicas still read these columns during a rolling deployment.
ALTER TABLE bigquery_export.destinations
    ADD CONSTRAINT bigquery_export_destinations_no_global_free_text
        CHECK (NOT include_free_text_in_answers AND NOT include_free_text);
