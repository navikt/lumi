import { describe, expect, it } from "vitest";
import { questionSql } from "../questionSql";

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
    const filter = `FROM \`team-esyfo-dev-1a2b.lumi_pilot.svar\`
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
