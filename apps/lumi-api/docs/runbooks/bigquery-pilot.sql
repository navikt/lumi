-- GoogleSQL. Only for the two-week comparison in ADR 0007.
-- Use the existing connection and the two approved sources in bigquery-export.md.
-- Compare complete Oslo days. Both boundary days can contain partial data.
DECLARE til DATE DEFAULT CURRENT_DATE('Europe/Oslo');
DECLARE fra DATE DEFAULT DATE_ADD(DATE_SUB(til, INTERVAL 12 MONTH), INTERVAL 1 DAY);

WITH gammel_per_dag AS (
  -- Only counts and fixed categories leave PostgreSQL. Keep the old positions
  -- even when the question at that position has changed.
  SELECT dato, app, survey_id, sporsmal_id, verdi, antall, feil_plass
  FROM EXTERNAL_QUERY(
    'projects/LUMI_PROSJEKT/locations/europe-north1/connections/lumi',
    """
    WITH svar AS (
      SELECT (f.opprettet AT TIME ZONE 'Europe/Oslo')::date AS dato,
             q.app, q.survey_id, q.sporsmal_id,
             f.feedback_json -> 'answers' -> q.plass ->> 'fieldId' AS felt,
             f.feedback_json -> 'answers' -> q.plass -> 'value' ->> q.nokkel AS verdi
      FROM public.feedback f
      JOIN (VALUES
        ('team-esyfo', 'bro-frontend', 'bro-kartleggingssporsmal', 'opplevelse', 0, 'rating'),
        ('teamsykefravr', 'syfomodiaperson', 'modia-kartleggingssporsmal', 'identifisering', 0, 'selectedOptionId'),
        ('teamsykefravr', 'syfomodiaperson', 'modia-kartleggingssporsmal', 'prioritering', 1, 'selectedOptionId')
      ) q(team, app, survey_id, sporsmal_id, plass, nokkel)
        ON f.team = q.team AND f.app = q.app
       AND COALESCE(NULLIF(f.feedback_json ->> 'surveyId', ''), f.survey_id) = q.survey_id
      WHERE f.opprettet >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - INTERVAL '12 months') AT TIME ZONE 'UTC'
        AND f.opprettet < date_trunc('day', CURRENT_TIMESTAMP, 'Europe/Oslo')
    )
    SELECT dato, app, survey_id, sporsmal_id,
           CASE WHEN sporsmal_id = 'opplevelse' AND verdi IN ('1','2','3','4','5') THEN verdi
                WHEN sporsmal_id <> 'opplevelse' AND verdi IN ('ja','nei') THEN verdi
                ELSE 'ukjent' END AS verdi,
           count(*) AS antall,
           count(*) FILTER (WHERE felt IS DISTINCT FROM sporsmal_id) AS feil_plass
    FROM svar
    WHERE verdi IS NOT NULL
    GROUP BY 1, 2, 3, 4, 5
    """
  )
), gammel AS (
  SELECT DATE_TRUNC(dato, ISOWEEK) AS uke, app, survey_id, sporsmal_id, verdi,
         SUM(antall) AS antall, SUM(feil_plass) AS feil_plass
  FROM gammel_per_dag
  WHERE dato >= fra AND dato < til
  GROUP BY uke, app, survey_id, sporsmal_id, verdi
), eksport AS (
  SELECT innsendt_dato, app, survey_id, sporsmal_id, oppdatert_tidspunkt,
         IF(rating_verdi BETWEEN 1 AND 5, CAST(rating_verdi AS STRING), 'ukjent') AS verdi
  FROM `ESYFO_PROSJEKT.lumi.vurderinger_bro_kartlegging`
  WHERE app = 'bro-frontend' AND survey_id = 'bro-kartleggingssporsmal'
    AND sporsmal_id = 'opplevelse'
  UNION ALL
  SELECT innsendt_dato, app, survey_id, sporsmal_id, oppdatert_tidspunkt,
         IF(valg_id IN ('ja', 'nei'), valg_id, 'ukjent') AS verdi
  FROM `ISYFO_PROSJEKT.lumi.svarverdier`
  WHERE app = 'syfomodiaperson' AND survey_id = 'modia-kartleggingssporsmal'
    AND sporsmal_type = 'SINGLE_CHOICE' AND sporsmal_id IN ('identifisering', 'prioritering')
), ny AS (
  SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke, app, survey_id, sporsmal_id, verdi,
         COUNT(*) AS antall, MIN(oppdatert_tidspunkt) AS forste, MAX(oppdatert_tidspunkt) AS siste
  FROM eksport
  WHERE innsendt_dato >= fra AND innsendt_dato < til
  GROUP BY uke, app, survey_id, sporsmal_id, verdi
)
SELECT uke, app, survey_id, sporsmal_id,
       SUM(COALESCE(gammel.antall, 0)) OVER sporsmal AS gammel_total,
       SUM(COALESCE(ny.antall, 0)) OVER sporsmal AS ny_total,
       verdi,
       COALESCE(gammel.antall, 0) AS gammel_antall,
       COALESCE(ny.antall, 0) AS ny_antall,
       COALESCE(ny.antall, 0) - COALESCE(gammel.antall, 0) AS avvik,
       COALESCE(gammel.feil_plass, 0) AS feil_plass,
       IF(MIN(ny.forste) OVER kilde <> MAX(ny.siste) OVER kilde
          OR DATE(MIN(ny.forste) OVER kilde, 'Europe/Oslo') <> til
          OR TIME(MIN(ny.forste) OVER kilde, 'Europe/Oslo') < TIME '01:00:00',
          ERROR('Sjekk når eksporten ble oppdatert. Kjør kontrollen etter dagens eksport.'),
          MAX(ny.siste) OVER kilde) AS oppdatert
FROM gammel FULL OUTER JOIN ny USING (uke, app, survey_id, sporsmal_id, verdi)
WINDOW sporsmal AS (PARTITION BY uke, app, survey_id, sporsmal_id),
       kilde AS (PARTITION BY app, survey_id)
ORDER BY app, survey_id, sporsmal_id, uke, verdi;
