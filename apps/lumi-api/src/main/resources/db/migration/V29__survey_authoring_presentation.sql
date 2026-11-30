-- Existing surveys use the floating panel. The revision keeps the project's
-- display mode at the time the author shares it.

ALTER TABLE survey_authoring_projects
    ADD COLUMN display_mode VARCHAR(16) NOT NULL DEFAULT 'dock',
    ADD CONSTRAINT chk_survey_authoring_display_mode
        CHECK (display_mode IN ('dock', 'inline'));

ALTER TABLE survey_authoring_revisions
    ADD COLUMN display_mode VARCHAR(16) NOT NULL DEFAULT 'dock',
    ADD CONSTRAINT chk_survey_authoring_revision_display_mode
        CHECK (display_mode IN ('dock', 'inline'));

-- Existing rows keep 'dock'. Dropping the default changes no stored row.
ALTER TABLE survey_authoring_revisions
    ALTER COLUMN display_mode DROP DEFAULT;

CREATE FUNCTION survey_authoring_revision_presentation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS
$$
DECLARE
    project survey_authoring_projects%ROWTYPE;
BEGIN
    -- The API from this migration on sets the display mode itself.
    IF NEW.display_mode IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT * INTO project
    FROM survey_authoring_projects
    WHERE id = NEW.project_id;

    -- Draft saves do not take the lock that sharing takes. The copied mode
    -- must belong to the draft version the revision was made from.
    IF NOT FOUND OR project.draft_version <> NEW.draft_version THEN
        RAISE EXCEPTION 'survey authoring project % changed while revision % was shared',
            NEW.project_id, NEW.revision_number
            USING ERRCODE = '40001';
    END IF;

    NEW.display_mode := project.display_mode;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_survey_authoring_revision_presentation
    BEFORE INSERT
    ON survey_authoring_revisions
    FOR EACH ROW
EXECUTE FUNCTION survey_authoring_revision_presentation();
