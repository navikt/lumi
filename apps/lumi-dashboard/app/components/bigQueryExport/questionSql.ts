import {
  BIGQUERY_DATASET_ID_PATTERN,
  type BigQueryExportDestination,
  GCP_PROJECT_ID_PATTERN,
} from "~/types/bigQueryExport";

export interface QuestionSelection {
  app: string;
  surveyId: string;
  fieldId: string;
  fieldType: "RATING" | "SINGLE_CHOICE" | "MULTI_CHOICE";
}

function validViewName(name: string) {
  return (
    /^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name) &&
    !["svar", "innsendinger", "fritekst"].includes(name.toLowerCase())
  );
}

export function questionSql(
  {
    projectId,
    datasetId,
  }: Pick<BigQueryExportDestination, "projectId" | "datasetId">,
  { app, surveyId, fieldId, fieldType }: QuestionSelection,
  viewName: string,
) {
  // IDs originate in submitted surveys. Never interpolate arbitrary content
  // into a script that someone will run with their own BigQuery permissions.
  if (
    !GCP_PROJECT_ID_PATTERN.test(projectId) ||
    !BIGQUERY_DATASET_ID_PATTERN.test(datasetId) ||
    ![app, surveyId, fieldId].every((id) => /^[\p{L}\p{N}_.:/-]+$/u.test(id)) ||
    !["RATING", "SINGLE_CHOICE", "MULTI_CHOICE"].includes(fieldType)
  )
    return null;

  const dataset = `${projectId}.${datasetId}`;
  const value = fieldType === "RATING" ? "rating_verdi" : "valg_id";
  const source = `FROM \`${dataset}.svar\`
WHERE app = '${app}'
  AND survey_id = '${surveyId}'
  AND sporsmal_id = '${fieldId}'
  AND sporsmal_type = '${fieldType}'`;

  return {
    counts: `SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke, ${value}, COUNT(*) AS antall
${source}
GROUP BY uke, ${value}
ORDER BY uke DESC, ${value};`,
    view: validViewName(viewName)
      ? `CREATE VIEW \`${dataset}.${viewName}\` AS
SELECT innsendt_dato, app, survey_id, sporsmal_id, ${value}, oppdatert_tidspunkt
${source};`
      : null,
  };
}
