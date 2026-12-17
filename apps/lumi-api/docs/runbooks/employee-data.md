# Opplysninger om ansatte

Bruk denne veiledningen i team eSyfo når et team ikke får fjernet opplysninger
om en ansatt, eller når dere vurderer hvor lenge Lumi trenger opplysningene.
[Slettejobben for svar](./automatic-retention.md) berører ingen av radene under.

## Følg opp en henvendelse

1. Bekreft miljø og team med den som melder saken. Avklar om den gjelder
   selve innholdet eller bare identiteten til den som gjorde en endring.
   Avtal en skjermet kanal hvis dere trenger flere opplysninger. Hold navn,
   Nav-ident, e-post og innhold utenfor GitHub og åpne kanaler.
2. Sjekk [hva teamet kan fjerne selv](https://navikt.github.io/lumi/referanse/sikkerhet#opplysninger-om-ansatte).
   Ikke be teamet slette en survey eller stoppe en eksport bare for å fjerne
   en identitet. Begge deler kan ramme andre i teamet.
3. Avgrens saken til riktig objekt. I Surveyverksted hører versjonene til
   prosjektet. Markører og arkivering gjelder alle apper med samme survey-ID
   i teamet. Eksportinnstillingene gjelder hele teamet.
4. Hvis standardvalgene ikke dekker saken, avklar med teamet og den
   personvernfaglige ansvarlige hvilket formål som fortsatt krever identiteten,
   når behovet opphører og hvem som følger opp. Dokumenter beslutningen og
   fristen i den interne saken. En endring i lagringen må gjennom egen
   gjennomgang. Ikke slå av databasens vern av historikken.
5. Kontroller resultatet for det aktuelle objektet etter tiltaket. Meld tilbake
   hva som ble fjernet, hva som gjenstår og når det skal følges opp. Skill
   mellom den aktive databasen og eventuelle kopier.

## Finn omfanget for ett team

Kjør i en lesesesjon med tilgang til de aktuelle skjemaene. Sett variabelen
`team` i psql med `\set team teamnavn`. Spørringen viser antall rader med
ansattopplysninger og datoen for den eldste raden i hver gruppe. Samme person
kan forekomme flere ganger. Tallene sier ingenting om når innholdet sist ble
brukt, og er ikke i seg selv grunnlag for sletting.

```sql
WITH poster AS (
    SELECT team, 'utkast' AS kilde, created_at AS tidspunkt
    FROM survey_authoring_projects
    UNION ALL
    SELECT p.team, 'delt versjon', r.created_at
    FROM survey_authoring_revisions r JOIN survey_authoring_projects p ON p.id = r.project_id
    UNION ALL
    SELECT team, 'markør', created_at FROM rating_marker WHERE created_by IS NOT NULL
    UNION ALL
    SELECT team, 'arkivering', archived_at FROM survey_metadata WHERE archived_by IS NOT NULL
    UNION ALL
    SELECT team, 'eksport', created_at FROM bigquery_export.destinations
    UNION ALL
    SELECT team, 'analyseprodukt', created_at FROM analysis_control.analysis_products
    UNION ALL
    SELECT team, 'produktutkast', created_at FROM analysis_control.analysis_product_drafts
    UNION ALL
    SELECT team, 'publisering', published_at FROM analysis_control.analysis_product_releases
    UNION ALL
    SELECT team, 'endringshistorikk', occurred_at FROM analysis_control.analysis_product_audit_events
)
SELECT kilde, count(*) AS antall, (min(tidspunkt) AT TIME ZONE 'Europe/Oslo')::date AS eldste
FROM poster
WHERE team = :'team'
GROUP BY kilde ORDER BY kilde;
```

## Kontroller hva som blir igjen

| Område | Hva må dere sjekke? |
| --- | --- |
| Surveyverksted | Utkastet har `created_by` og `updated_by`. En delt versjon har sin egen `created_by`, som vises for teamet. Deling av et uendret utkast gjenbruker versjonen. Ved sletting av prosjektet skal ingen versjoner stå igjen med samme `project_id`. |
| Markører | En markør forklarer en hendelse i grafen. Endring av teksten fjerner ikke `created_by`. Kontroller markørens ID og team. |
| Arkivering | Dashboardet bruker `archived_at` for å skjule surveyen. Etter gjenoppretting blir raden stående med både `archived_at` og `archived_by` satt til `NULL`. |
| BigQuery | `created_by` og `updated_by` viser hvem som satte opp og sist lagret eksporten. Et bytte av datasett beholder den første. Ved [fullført stopp](./bigquery-export.md#stopping-an-export) er raden i `destinations` borte. `team_runs` har bare team og siste starttid. |
| Eldre analyseprodukter | Sjekk også produktet og utkastet, inkludert `validated_by`. Publisering og revisjon har egne felt, `published_by` og `actor_id`. Status `DELETED` dokumenterer ikke fysisk sletting. [V19](../../src/main/resources/db/migration/V19__analysis_product_control_plane.sql) beskytter publiserte versjoner og revisjonshistorikk mot endring og sletting. |

## Logger og kopier

Be plattformen bekrefte hvem som kan lese eller gjenopprette data, hvor lenge
de finnes og hvordan en slettesak håndteres. Hent en datert bekreftelse for
Loki, nav-logs og katastrofekopien hver for seg. Kontroller Cloud SQL-instansens
egne sikkerhetskopier og eventuell lagring av transaksjonslogger separat.
Se [gjenoppretting av databasen](./database-recovery.md). Ved gjenoppretting
må dere sjekke om slettinger etter kopitidspunktet må gjentas før data brukes igjen.
