import { describe, expect, it } from "vitest";
import { questionSql, submissionSql } from "../questionSql";

const target = { projectId: "team-esyfo-dev-1a2b", datasetId: "lumi_pilot" };
const rating = {
  app: "bro-frontend",
  surveyId: "bro-kartleggingssporsmal",
  fieldId: "opplevelse",
  fieldType: "RATING",
} as const;

describe("questionSql", () => {
  it("uses the same question for weekly counts and the pilot view", () => {
    const sql = questionSql(target, rating, "vurderinger_bro_kartlegging");
    const filter = `FROM \`team-esyfo-dev-1a2b.lumi_pilot.svarverdier\`
WHERE app = 'bro-frontend'
  AND survey_id = 'bro-kartleggingssporsmal'
  AND sporsmal_id = 'opplevelse'
  AND sporsmal_type = 'RATING'`;
    expect(
      sql?.counts,
    ).toBe(`SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke, rating_verdi, COUNT(*) AS antall
${filter}
GROUP BY uke, rating_verdi
ORDER BY uke DESC, rating_verdi;`);
    expect(
      sql?.view,
    ).toBe(`CREATE VIEW \`team-esyfo-dev-1a2b.lumi_pilot.vurderinger_bro_kartlegging\` AS
SELECT innsendt_dato, app, survey_id, sporsmal_id, rating_verdi, oppdatert_tidspunkt
${filter};`);
  });

  it.each(["MULTI_CHOICE", "SINGLE_CHOICE"] as const)(
    "uses option IDs for %s",
    (fieldType) => {
      const sql = questionSql(target, { ...rating, fieldType }, "valg");
      expect(sql?.counts).toContain("GROUP BY uke, valg_id");
      expect(sql?.counts).not.toMatch(/innsending_id|fritekst|valg_tekst/i);
      expect(sql?.view).toContain(`sporsmal_type = '${fieldType}'`);
      expect(sql?.view).toContain("sporsmal_id, valg_id, oppdatert_tidspunkt");
      expect(sql?.view).not.toMatch(
        /innsending_id|fritekst|valg_tekst|rating_verdi|GRANT|REPLACE/i,
      );
    },
  );

  it.each([
    "",
    "svar",
    "SvarVerdier",
    "Innsendinger",
    "fritekst",
    "1",
    "a.b",
    "x`",
    "x".repeat(101),
  ])("keeps the counts independent of an unsuitable view name %s", (name) => {
    const sql = questionSql(target, rating, name);
    expect(sql?.view).toBeNull();
    expect(sql?.counts).toContain("COUNT(*)");
  });

  it.each([
    { app: "a'" },
    { surveyId: "a\\b" },
    { fieldId: "x\n" },
    { fieldId: "" },
  ])("refuses unsafe or missing IDs %o", (invalid) => {
    expect(questionSql(target, { ...rating, ...invalid }, "test")).toBeNull();
  });
});

describe("submissionSql", () => {
  const destination = { ...target, freeTextSurveys: [] };

  it("keeps a single response from one snapshot, in answer and choice order", () => {
    const sql = submissionSql(destination, rating);
    expect(sql).toMatch(/^SELECT svar_nr, sporsmal_tekst,\s+STRING_AGG/);
    expect(sql).toContain("FROM `team-esyfo-dev-1a2b.lumi_pilot.svarverdier`");
    expect(sql).toContain("WHERE app = 'bro-frontend'");
    expect(sql).toContain("AND survey_id = 'bro-kartleggingssporsmal'");
    expect(sql).toContain("WHEN 'RATING' THEN CAST(rating_verdi AS STRING)");
    expect(sql).toContain("WHEN 'TEXT' THEN NULL");
    expect(sql).toContain("STRING_AGG(");
    expect(sql).toContain("COALESCE(valg_tekst, valg_id)");
    expect(sql).toContain("ORDER BY valg_nr, valg_id");
    expect(sql).toMatch(
      /GROUP BY oppdatert_tidspunkt, innsendt_tidspunkt, innsending_id,\s+svar_nr, sporsmal_nr/,
    );
    expect(sql).toMatch(
      /QUALIFY DENSE_RANK\(\) OVER \(\s+ORDER BY oppdatert_tidspunkt DESC, innsendt_tidspunkt DESC, innsending_id\s+\) = 1/,
    );
    expect(sql).toMatch(/ORDER BY svar_nr, sporsmal_id;$/);
    expect(sql).not.toMatch(
      /SELECT \*|JOIN|fritekst|innsending_id = |sporsmal_id = /i,
    );
  });

  it("accepts a specific submission and only reads text when enabled", () => {
    const id = "0123456789ABCDEF".repeat(2);
    const enabled = { ...target, freeTextSurveys: [rating] };
    const sql = submissionSql(enabled, rating, id);
    expect(sql).toContain(`AND innsending_id = '${id.toLowerCase()}'`);
    expect(sql).toContain("WHEN 'TEXT' THEN fritekst");
    for (const other of [
      { ...rating, app: "other" },
      { ...rating, surveyId: "other" },
    ]) {
      expect(submissionSql(enabled, other)).toContain("WHEN 'TEXT' THEN NULL");
      expect(submissionSql(enabled, other)).not.toContain("fritekst");
    }
    const weekly = questionSql(enabled, rating, "intern");
    expect(weekly?.counts).not.toMatch(/innsending_id|fritekst/i);
    expect(weekly?.view).not.toMatch(/innsending_id|fritekst/i);
  });

  it.each(["abc", "x".repeat(32), "a".repeat(33), "id' OR TRUE --"])(
    "never falls back to a different submission for invalid ID %s",
    (id) => {
      expect(submissionSql(destination, rating, id)).toBeNull();
    },
  );

  it("checks the app and survey together for every query", () => {
    const restricted = {
      ...destination,
      selectedSurveys: [
        { app: rating.app, surveyId: "other" },
        { app: "other", surveyId: rating.surveyId },
      ],
    };
    expect(questionSql(restricted, rating, "view")).toBeNull();
    expect(submissionSql(restricted, rating)).toBeNull();
    expect(submissionSql(restricted, restricted.selectedSurveys[0])).toContain(
      "survey_id = 'other'",
    );
  });

  it.each([
    { app: "a'" },
    { surveyId: "a\\b" },
    { projectId: "a`b" },
    { datasetId: "dataset.a" },
    { selectedSurveys: [] },
  ])("refuses invalid survey or target %o", (invalid) => {
    const source = { ...destination, ...invalid };
    const survey = { ...rating, ...invalid };
    expect(submissionSql(source, survey)).toBeNull();
    expect(questionSql(source, survey, "test")).toBeNull();
  });
});
