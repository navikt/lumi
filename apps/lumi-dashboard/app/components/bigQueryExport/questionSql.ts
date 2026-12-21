import {
  BIGQUERY_DATASET_ID_PATTERN,
  type BigQueryExportDestination,
  type BigQuerySurvey,
  GCP_PROJECT_ID_PATTERN,
  includesFreeText,
} from "~/types/bigQueryExport";

export interface QuestionSelection extends BigQuerySurvey {
  fieldId: string;
  fieldType: "RATING" | "SINGLE_CHOICE" | "MULTI_CHOICE";
}

type Target = Pick<
  BigQueryExportDestination,
  "projectId" | "datasetId" | "selectedSurveys"
>;

function validViewName(name: string) {
  return (
    /^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name) &&
    !["svar", "svarverdier", "innsendinger", "fritekst"].includes(
      name.toLowerCase(),
    )
  );
}

// IDs originate in submitted surveys. Never interpolate arbitrary content
// into a script that someone will run with their own BigQuery permissions.
const safeId = /^[\p{L}\p{N}_.:/-]+$/u;

export function canQuerySurvey(
  { projectId, datasetId, selectedSurveys }: Target,
  { app, surveyId }: BigQuerySurvey,
) {
  return (
    GCP_PROJECT_ID_PATTERN.test(projectId) &&
    BIGQUERY_DATASET_ID_PATTERN.test(datasetId) &&
    safeId.test(app) &&
    safeId.test(surveyId) &&
    (!selectedSurveys ||
      selectedSurveys.some((s) => s.app === app && s.surveyId === surveyId))
  );
}

function surveySource(target: Target, survey: BigQuerySurvey) {
  if (!canQuerySurvey(target, survey)) return null;
  return `FROM \`${target.projectId}.${target.datasetId}.svarverdier\`
WHERE app = '${survey.app}'
  AND survey_id = '${survey.surveyId}'`;
}

// Read a single table so that an update between the two loads cannot mix runs.
// Timestamps are rounded to hours. The ID breaks ties without splitting answers.
export function submissionSql(
  target: Target & Pick<BigQueryExportDestination, "freeTextSurveys">,
  survey: BigQuerySurvey,
  submissionId = "",
) {
  const source = surveySource(target, survey);
  if (!source || (submissionId && !/^[a-f0-9]{32}$/i.test(submissionId)))
    return null;
  const filter = submissionId
    ? `\n  AND innsending_id = '${submissionId.toLowerCase()}'`
    : "";

  return `SELECT svar_nr, sporsmal_tekst,
       STRING_AGG(
         CASE sporsmal_type
           WHEN 'RATING' THEN CAST(rating_verdi AS STRING)
           WHEN 'TEXT' THEN ${includesFreeText(target, survey) ? "fritekst" : "NULL"}
           ELSE COALESCE(valg_tekst, valg_id)
         END, ', ' ORDER BY valg_nr, valg_id
       ) AS svarverdi,
       sporsmal_nr, sporsmal_type, sporsmal_id, innsending_id, innsendt_tidspunkt
${source}${filter}
GROUP BY oppdatert_tidspunkt, innsendt_tidspunkt, innsending_id,
         svar_nr, sporsmal_nr, sporsmal_id, sporsmal_tekst, sporsmal_type
QUALIFY DENSE_RANK() OVER (
  ORDER BY oppdatert_tidspunkt DESC, innsendt_tidspunkt DESC, innsending_id
) = 1
ORDER BY svar_nr, sporsmal_id;`;
}

export function questionSql(
  target: Target,
  selection: QuestionSelection,
  viewName: string,
) {
  const survey = surveySource(target, selection);
  const { fieldId, fieldType } = selection;
  if (
    !survey ||
    !safeId.test(fieldId) ||
    !["RATING", "SINGLE_CHOICE", "MULTI_CHOICE"].includes(fieldType)
  )
    return null;

  const value = fieldType === "RATING" ? "rating_verdi" : "valg_id";
  const source = `${survey}
  AND sporsmal_id = '${fieldId}'
  AND sporsmal_type = '${fieldType}'`;

  return {
    counts: `SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke, ${value}, COUNT(*) AS antall
${source}
GROUP BY uke, ${value}
ORDER BY uke DESC, ${value};`,
    view: validViewName(viewName)
      ? `CREATE VIEW \`${target.projectId}.${target.datasetId}.${viewName}\` AS
SELECT innsendt_dato, app, survey_id, sporsmal_id, ${value}, oppdatert_tidspunkt
${source};`
      : null,
  };
}
