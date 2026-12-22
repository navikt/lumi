---
title: BigQuery og Metabase
---

# BigQuery og Metabase

Velg hvilke surveyer Lumi skal kopiere til teamets GCP-prosjekt. Dere kan [lese én besvarelse i innsendt rekkefølge](#besvarelse) eller [sjekke uketallene](#uketall) i BigQuery uten å dele noe på Datamarkedsplassen.

Alle team kan sette opp eksporten selv. Lumi begynner å kopiere svar når dere trykker på **Start eksporten**. Vil dere prøve med én survey, kryss av for den under **Velg surveyer** før dere starter.

## Før dere begynner

- Skal dere opprette et nytt datasett, må den som kjører SQL-en kunne lage datasett og gi tilgang i teamets GCP-prosjekt.
- Oppdater teamets kopi av [etterlevelsesmalen E726](https://etterlevelse.ansatt.nav.no/dokumentasjon/201b8151-d312-4c76-bf44-2716d40a417a) og behandlingen i Behandlingskatalogen. Beskriv hva dere skal bruke svarene i BigQuery til og hvem dere eventuelt deler dem med. Se [spillereglene hos NADA](https://docs.knada.io/juridisk/spilleregler/).
- Vurder på nytt om dere trenger en personvernkonsekvensvurdering (PVK). Er dere i tvil, avklar med personvernombudet.
- Skal dere [ta med fritekst](#fritekst-valg), må teamets PVK dekke fritekst i BigQuery.

## Slik setter dere opp eksporten

1. Velg **Eksporter** og **Gå til BigQuery-eksport**. Sjekk at dere har valgt riktig team. Lumi fyller inn **GCP-prosjekt** fra Nais og foreslår `lumi` som **Datasett**.
2. Fyll inn navnet på teamets Lumi-datasett og velg **Sjekk tilkoblingen**. Lumi kontrollerer blant annet prosjekt, region og innhold. For å teste skrivetilgangen oppretter og sletter Lumi en tom testtabell.
3. Mangler datasettet, [opprett det i BigQuery](#nytt-datasett) og velg **Sjekk tilkoblingen** igjen. Se [Når noe feiler](#feil) hvis Lumi fortsatt ikke får kontakt.
4. Når Lumi bekrefter at datasettet er klart, sjekk navnet. Velg **Endre datasett** hvis navnet er feil.
5. Sjekk [hvilke surveyer som blir med](#utvalg). Velg eventuelt [fritekst per survey](#fritekst-valg). Trykk på **Start eksporten**. Lumi sjekker tilkoblingen på nytt før den første kjøringen settes i kø.

### Velg surveyer {#utvalg}

- **Alle teamets surveyer** er valgt på forhånd. Nye og arkiverte surveyer blir med.
- Med **Velg surveyer** kan dere krysse av for opptil 200 surveyer. Lumi viser surveyer med registrerte svar, gruppert etter app. Krysser dere av for alle i en app, gjelder det surveyene i lista nå. Nye surveyer må dere legge til selv. En valgt survey blir med selv om dere arkiverer den.

Under **Surveyer i eksporten** ser dere utvalget. Merket **Fritekst** viser hvilke surveyer dere tar med fritekst fra. Lista kan inneholde surveyer uten svar de siste tolv månedene. Bare svar fra denne perioden blir med i tabellene.

Vil dere stoppe én survey, trykk på **Velg surveyer** under **Innstillinger**. Bytt fra alle til et utvalg hvis det trengs. Fjern krysset for surveyen. Velg **Lagre endringer**. Svarene forsvinner fra begge tabellene ved neste vellykkede oppdatering. Krysser dere av igjen, får dere også med tidligere svar fra de siste tolv månedene. Bruk [**Stopp eksporten**](#stopp) hvis dere vil stoppe alle.

### Har dere allerede en eksport? {#eksisterende-eksport}

Behold datasettet. Lumi oppdaterer `innsendinger` og oppretter `svarverdier` der. Først når Lumi har skrevet begge tabellene, fjerner Lumi de gamle tabellene `svar` og `fritekst` som er merket for teamet. Dere trenger ikke slette noe eller kjøre oppsettet på nytt.

Oppdater spørringer og views som leser `svar` eller `fritekst`, slik at de leser `svarverdier`. Sjekk hvilke kolonner dere deler. Bruk `sporsmal_type IN ('RATING', 'SINGLE_CHOICE', 'MULTI_CHOICE')` for å få de samme spørsmålstypene som i `svar`. Kolonnen `tekst` i den gamle friteksttabellen heter nå `fritekst`.

Lumi beholder utvalget av surveyer. Hadde dere slått på fritekst for hele eksporten, slår Lumi den av og setter en oppdatering i kø. Teksten forsvinner ved neste vellykkede oppdatering. Dere kan da [velge hvilke surveyer dere trenger fritekst fra](#fritekst-valg).

### Opprett et nytt datasett {#nytt-datasett}

Vet dere at teamet mangler et datasett, kan dere gå rett til **Opprett et nytt datasett**. Har dere allerede sjekket tilkoblingen og fått beskjed om at datasettet mangler, ligger SQL-en under meldingen.

Velg **Kopier SQL** og **Åpne BigQuery**. Lim inn hele skriptet i en ny spørring og velg **Run**. Den som kjører skriptet, må kunne opprette datasett og gi tilgang i prosjektet.

Gå tilbake til fanen i Lumi og velg **Sjekk tilkoblingen** når datasettet er klart. Lumi husker prosjektet og datasettet i samme fane.

### Hva SQL-en gjør {#sql}

Dashboardet fyller inn teamets prosjekt, datasettet, teamnavnet og Lumis tjenestekonto der det står `PROSJEKT`, `lumi`, `TEAM` og `LUMIS-TJENESTEKONTO`.

```sql
SET @@location = 'europe-north1';

CREATE SCHEMA `PROSJEKT.lumi`
  OPTIONS (
    location = 'europe-north1',
    labels = [('lumi-team', 'TEAM')],
    max_time_travel_hours = 48,
    description = 'Svar fra Lumi. Lumi oppdaterer tabellene hver natt.'
  );

GRANT `roles/bigquery.dataEditor`
  ON SCHEMA `PROSJEKT.lumi`
  TO "serviceAccount:LUMIS-TJENESTEKONTO";
```

- `SET @@location` kjører SQL-en i `europe-north1`. Lumi skriver bare til datasett i den regionen.
- `CREATE SCHEMA` lager et nytt datasett og setter time travel til 48 timer. Det er hvor lenge BigQuery tar vare på slettede eller erstattede rader.
- `lumi-team` er navnet på en merkelapp på datasettet. Verdien er teamnavnet fra Nais, for eksempel `team-esyfo`. Lumi stopper eksporten hvis merkelappen mangler eller viser et annet team.
- `GRANT` gir Lumis tjenestekonto rollen BigQuery Data Editor på hele det nye datasettet. Rollen gir ingen tilgang til resten av prosjektet.

Kjør hele skriptet samlet. Hvis navnet er i bruk, stopper skriptet før `GRANT`. Velg et annet navn hvis datasettet brukes til noe annet. Ikke kjør `GRANT` alene.

Hvis Lumi mangler tilgang etter at datasettet er opprettet, sjekk at datasettet bare brukes til Lumi. Velg **Åpne datasettet** og gi tjenestekontoen i feilmeldingen rollen BigQuery Data Editor på dette datasettet. Velg **Sjekk tilkoblingen** på nytt i Lumi.

### Les én besvarelse i innsendt rekkefølge {#besvarelse}

Etter første vellykkede kjøring viser Lumi tidspunkt og antall rader i hver tabell. Bruk `innsendinger` når dere teller besvarelser. Vil dere se hva noen svarte på hvert spørsmål, finner dere det i `svarverdier` alene.

1. Åpne **SQL-eksempler** og velg **App** og **Survey**. Felt med bare ett valg er fylt inn. Valgene i SQL-eksemplene endrer ikke hvilke surveyer som eksporteres.
2. Åpne **Vis hele besvarelsen**. Lim inn en `innsending_id` fra BigQuery i **Innsendings-ID (valgfritt)** eller la feltet stå tomt. Da velger spørringen én besvarelse fra den siste timen med svar i tabellen.
3. Velg **Kopier spørring for besvarelsen** og **Åpne BigQuery**. Lim inn spørringen og velg **Run**.

Spørringen samler flervalg på én rad per spørsmål. Den følger rekkefølgen på svarene som ble sendt inn. Datospørsmål er utelatt. Når fritekst er av for surveyen, viser raden for et besvart tekstfelt `NULL` som svarverdi.

Skriver dere SQL selv, kan dere se hvert valgte alternativ på en egen rad. Bytt ut `PROSJEKT`, `lumi` og `INNSENDING_ID` med egne verdier.

```sql
SELECT svar_nr, sporsmal_nr, sporsmal_tekst, sporsmal_type,
       rating_verdi, valg_nr, valg_tekst
FROM `PROSJEKT.lumi.svarverdier`
WHERE innsending_id = 'INNSENDING_ID'
ORDER BY svar_nr, valg_nr
```

### Sjekk uketallene {#uketall}

1. Åpne **SQL-eksempler** og velg **App**, **Survey** og **Spørsmål**. Lumi viser antall per verdi for den siste hele uken med svar på vurderings- eller valgspørsmålet.
2. Velg **Kopier spørring for uketall** og **Åpne BigQuery**. Lim inn spørringen og velg **Run**.
3. Finn samme mandagsdato i kolonnen `uke`. Sammenlign `antall` for hver `rating_verdi` eller `valg_id` med tallene i Lumi. Ved flervalg teller hvert valgte alternativ én gang.

Uken går fra mandag til søndag i norsk tid. Spørringen viser også uker som bare delvis er med i eksporten. Hvis noen har slettet svar siden siste eksport, kan tallene i Lumi ha endret seg. [Sjekk når tabellene ble oppdatert](#ferskhet).

## Velg fritekst per survey {#fritekst-valg}

Fritekst er av som standard, også for nye surveyer. Dere kan ta med fritekst fra opptil 200 surveyer i eksporten. Bruker to apper samme survey-ID, velger dere fritekst for hver app.

Lumi viser valget for surveyer med tekstfelt i skjemaer som er sendt inn de siste tolv månedene. Mangler skjemaet, ser Lumi etter fritekstsvar i samme periode.

Sjekk hvem som har tilgang til `svarverdier`, også via datasettet. Alle med tilgang kan lese all teksten i tabellen. Brukerne kan skrive navn og helseopplysninger. Lumi [maskerer kjente mønstre](/referanse/sikkerhet#pii-maskering) som fødselsnummer, e-post og telefonnummer, men ikke navn. Del bare [avgrensede views uten fritekst](#datamarkedsplassen) utenfor teamet.

Har dere allerede en eksport, åpner dere **Velg surveyer** under **Innstillinger**.

- Med **Alle teamets surveyer** åpner dere **Velg fritekst per survey (valgfritt)** og krysser av for **Ta med fritekst fra …** under riktig app.
- Med **Velg surveyer** krysser dere av for **Ta med fritekst** ved siden av en valgt survey.

Bekreft at teamets PVK dekker fritekst i BigQuery og at dere har sjekket hvem som kan lese `svarverdier`. Én avkrysning gjelder hele utvalget. Velg **Start eksporten** eller **Lagre endringer**. Lumi tar også med tidligere fritekstsvar fra de siste tolv månedene.

Dere må bekrefte på nytt hvis dere legger til fritekst fra flere surveyer eller flytter eksporten med fritekst til et annet prosjekt eller datasett. Fjerner dere bare fritekst, kan dere lagre uten å bekrefte.

Slå av fritekst ved å fjerne krysset for fritekst eller velge **Fjern fritekst fra …**. Velg **Lagre endringer**. Neste vellykkede oppdatering setter `fritekst` og `maskert` til `NULL` for surveyen. Besvarte tekstfelt beholder raden med `sporsmal_type = 'TEXT'`.

## Når Lumi oppdaterer tabellene {#oppdatering}

Lumi erstatter innholdet i tabellene med svarene fra de siste tolv månedene

- hver natt etter kl. 01
- når dere velger **Oppdater tabellene nå**
- når noen sletter svar i dashboardet
- når dere lagrer endringer under **Innstillinger**

Lumi kjører høyst én gang per fem minutter for hvert team, også når dere bytter datasett eller stopper eksporten og setter den opp igjen. Feiler en kjøring, prøver Lumi igjen etter én time, og ventetiden dobles for hver ny feil, opp til ett døgn.

Lumi oppdaterer først `svarverdier`, deretter `innsendinger`. Feiler en kjøring underveis, kan tabellene komme fra ulike kjøringer. [Sjekk når tabellene ble oppdatert](#ferskhet) før dere bruker tallene.

Er det ingen svar til en tabell, tømmer Lumi den. Tabellen og tilgangene på den blir stående.

Velg **Åpne datasettet i BigQuery** for å se tabellene i Google Cloud-konsollen.

## Teamets ansvar {#ansvar}

Nav er behandlingsansvarlig. På vegne av Nav har dere ansvaret for kopien i teamets prosjekt: hvem som får tilgang på Datamarkedsplassen, hva dataene brukes til, og at behandlingen i Behandlingskatalogen dekker delingen. Lumi oppdaterer kopien etter beste evne. Team eSyfo drifter Lumi uten avtalt tjenestenivå (SLA).

- Sletter dere et svar i dashboardet, starter Lumi en ny kjøring. Svaret forsvinner fra BigQuery etter noen minutter når kjøringen lykkes. Feiler den, forsvinner svaret når Lumi har prøvd igjen og lykkes, se [Når Lumi oppdaterer tabellene](#oppdatering).
- Svar som blir eldre enn tolv måneder, forsvinner ved neste vellykkede kjøring.
- BigQuery tar vare på slettede rader i 48 timer (time travel). Google tar vare på dem i sju dager til (fail-safe), uten at dere kan lese dem.
- Lumi oppdaterer ikke kopier dere lager selv, for eksempel lagrede resultater i Metabase, tabeller i notebooks og statiske datafortellinger. Sletter dere et svar, må dere slette det der også og si fra til dem dere har delt dataene med.
- Hver tabell forsvinner sju dager etter at Lumi sist skrev den, for eksempel hvis dere fjerner Lumis tilgang eller kjøringene feiler.

Kolonnen `fritekst` i `svarverdier` kan inneholde personopplysninger. Når få har svart, kan tidspunkt, app, enhetstype og svar likevel avsløre hvem som svarte. Registrer derfor tabellene som personopplysninger. Ikke koble tabellene med andre data om brukerne, for eksempel på tidspunkt, uten at PVK-en dekker det.

`innsending_id` er pseudonymisert, ikke anonymisert. Team eSyfo, som drifter Lumi, har nøkkelen og kan i prinsippet koble ID-en tilbake til svaret i Lumi.

## Del dataene på Datamarkedsplassen {#datamarkedsplassen}

Andre i Nav kan lese beskrivelsen av dataproduktet. Teamet godkjenner hvem som får lese dataene. Datamarkedsplassen kaller hver tabell eller view et datasett. Del et view som bare viser de kolonnene og spørsmålene mottakeren trenger. Filtrer på app og survey. En tilgang til hele tabellen omfatter også nye surveyer og fritekst som dere senere tar med.

1. Når dere har [sjekket uketallene](#uketall), velger dere **Lag et view for deling** og fyller inn **Navn på viewet**. Velg **Kopier SQL for viewet** og kjør SQL-en i BigQuery. Viewet viser enkeltsvar med dato for det valgte spørsmålet. Se gjennom radene før dere deler. SQL-en gir ingen nye tilganger.

   I piloten deler eSyfo vurderingene for spørsmålet `opplevelse` med iSyfo. Bruk navnet `vurderinger_bro_kartlegging` slik at det stemmer med kontrollspørringen.

   ```sql
   CREATE VIEW `PROSJEKT.lumi.vurderinger_bro_kartlegging` AS
   SELECT innsendt_dato, app, survey_id, sporsmal_id, rating_verdi, oppdatert_tidspunkt
   FROM `PROSJEKT.lumi.svarverdier`
   WHERE app = 'bro-frontend'
     AND survey_id = 'bro-kartleggingssporsmal'
     AND sporsmal_id = 'opplevelse'
     AND sporsmal_type = 'RATING'
   ```

   Bruker dere eksempelet utenfor piloten, bytt ut navnene og ID-ene med deres egne. Behold alle filtrene.
2. Gå til [Datamarkedsplassen](https://data.ansatt.nav.no/dataproduct/new) og legg til et nytt dataprodukt. Velg teamets gruppe og skriv hva dataene kan brukes til. Skriv også dette i beskrivelsen: «Lumi vet ikke hvem som svarte, så svarene er ikke filtrert for kode 6 og 7.»
3. Legg til viewene som datasett i dataproduktet, og velg at de inneholder personopplysninger. Datamarkedsplassen autoriserer automatisk et view som bygger på tabeller i samme datasett.
4. Gi tilgang til dem som skal bruke dataene, eller la dem søke om tilgang. Tilgang kan gis til en bruker, en gruppe eller en service account. De som søker, må ha en behandling i Behandlingskatalogen.

Skal et annet team lese dataene fra Airflow eller Knada, gir dere tilgang til tjenestekontoen til det andre teamet. Det andre teamet kjører spørringen i sitt eget prosjekt.

Den som skal bruke dataene i Metabase, må få tilgang hver for seg. Tilgang gitt til en gruppe følger ikke med til Metabase. Se [Metabase hos NADA](https://docs.knada.io/analyse/metabase/) og [tilgangsstyring hos NADA](https://docs.knada.io/dataprodukter/tilgangsstyring/).

::: warning Tilgangene forsvinner med tabellen
Tilganger gitt på Datamarkedsplassen ligger på tabellen eller viewet. Når en tabell slettes eller utløper, forsvinner tilgangene til den. Det gjelder også når dere velger **Stopp eksporten** eller bytter datasett. Et view virker videre når Lumi tømmer tabellene, men ikke når tabellene er slettet. Mangler en tabell eller et view i sju dager, fjerner Datamarkedsplassen datasettet fra dataproduktet og databasen fra Metabase.
:::

## Lag grafer og dashboard i Metabase {#metabase}

Velg **Legg til i Metabase** på datasettet på Datamarkedsplassen. Metabase lager en samling med samme tilgang som datasettet. Lagre Metabase-spørsmål og -dashboard i den samlingen, ikke i en åpen samling.

Metabase kan ikke koble sammen tabeller som er tilgangsbegrenset. Bruk et view basert på `svarverdier`. Ta med kolonnene dere trenger for grafen i spørringsbyggeren. Filtrer på `app`, `survey_id` og `sporsmal_id`, og tell rader per `rating_verdi` eller `valg_tekst` for å få fordelingen. Utviklingen over tid får dere med snittet av `rating_verdi` per uke på `innsendt_dato`.

### Spørringer {#sporringer}

Spørringene fungerer i Metabase og i BigQuery. Bytt ut `PROSJEKT` med prosjektet, og `lumi` med datasettet hvis det heter noe annet. Bruker dere et view, bytter dere ut tabellnavnet med navnet på viewet.

En spørsmåls-ID er bare unik innenfor én app og én survey. Filtrer derfor alltid på `app`, `survey_id`, `sporsmal_id` og `sporsmal_type`. Denne spørringen viser ID-ene i en app.

```sql
SELECT survey_id,
       sporsmal_id,
       sporsmal_type,
       rating_variant,
       ANY_VALUE(sporsmal_tekst) AS sporsmal_tekst,
       COUNT(DISTINCT innsending_id) AS innsendinger,
       MIN(innsendt_dato) AS forste_dato,
       MAX(innsendt_dato) AS siste_dato
FROM `PROSJEKT.lumi.svarverdier`
WHERE app = 'APP'
GROUP BY survey_id, sporsmal_id, sporsmal_type, rating_variant
ORDER BY survey_id, sporsmal_id
```

Bytt ut `APP`, `SURVEY` og `SPORSMAL` i spørringene under med verdiene dere fant.

Fordeling på et vurderingsspørsmål:

```sql
SELECT rating_verdi, COUNT(*) AS antall
FROM `PROSJEKT.lumi.svarverdier`
WHERE app = 'APP' AND survey_id = 'SURVEY' AND sporsmal_id = 'SPORSMAL'
  AND sporsmal_type = 'RATING'
GROUP BY rating_verdi
ORDER BY rating_verdi
```

Snitt per uke. Uken begynner på mandag, som i dashboardet:

```sql
SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke,
       ROUND(AVG(rating_verdi), 2) AS snitt,
       COUNT(*) AS antall
FROM `PROSJEKT.lumi.svarverdier`
WHERE app = 'APP' AND survey_id = 'SURVEY' AND sporsmal_id = 'SPORSMAL'
  AND sporsmal_type = 'RATING'
GROUP BY uke
ORDER BY uke
```

NPS for ett spørsmål, andelen som svarte 9 eller 10 minus andelen som svarte fra 0 til 6:

```sql
SELECT ROUND(100 * SAFE_DIVIDE(
         COUNTIF(rating_verdi >= 9) - COUNTIF(rating_verdi <= 6),
         COUNT(*)
       )) AS nps,
       COUNT(*) AS antall
FROM `PROSJEKT.lumi.svarverdier`
WHERE app = 'APP' AND survey_id = 'SURVEY' AND sporsmal_id = 'SPORSMAL'
  AND sporsmal_type = 'RATING'
```

Andel som valgte hvert alternativ, av dem som svarte på spørsmålet. Den som hoppet over spørsmålet eller ikke fikk se det, er ikke med. For flervalg kan summen bli over 100 prosent:

```sql
WITH sporsmal AS (
  SELECT innsending_id, valg_id, valg_tekst
  FROM `PROSJEKT.lumi.svarverdier`
  WHERE app = 'APP' AND survey_id = 'SURVEY' AND sporsmal_id = 'SPORSMAL'
    AND sporsmal_type IN ('SINGLE_CHOICE', 'MULTI_CHOICE')
)
SELECT valg_id,
       ANY_VALUE(valg_tekst) AS valg_tekst,
       COUNT(*) AS antall,
       ROUND(100 * COUNT(*) / (SELECT COUNT(DISTINCT innsending_id) FROM sporsmal), 1) AS prosent
FROM sporsmal
GROUP BY valg_id
ORDER BY antall DESC
```

Antall innsendinger per dag i hver survey, uten arkiverte surveyer:

```sql
SELECT innsendt_dato, app, survey_id, COUNT(*) AS innsendinger
FROM `PROSJEKT.lumi.innsendinger`
WHERE NOT survey_arkivert
GROUP BY innsendt_dato, app, survey_id
ORDER BY innsendt_dato
```

### Sammenlign med en eldre spørring

Sjekk først [når tabellene ble oppdatert](#ferskhet). Sammenlign én uke om gangen med samme app, survey og datointervall. Bruk `innsendt_dato` for å få samme ukegrense i norsk tid. Eksporten tar bare med de siste tolv månedene, så den eldste uka kan være ufullstendig.

Sjekk hvordan den gamle spørringen finner spørsmålet. Hvis den leser det første svaret og brukeren hopper over det første spørsmålet, kan svaret på neste spørsmål bli telt på feil sted. Bruk `sporsmal_id` og sammenlign antallet som svarte på hvert spørsmål før dere sammenligner andeler. Se også [Dette påvirker tallene](#tolkning).

## Lag en datafortelling {#datafortelling}

En datafortelling er et Quarto-dokument som teamet publiserer på Datamarkedsplassen med teamets token. Alle ansatte i Nav kan lese interne datafortellinger. Derfor gjelder dette:

- Regn ut tallene i SQL-en. Fortellingen skal bare hente ferdige tall.
- Vis bare grupper med minst fem svar, med `HAVING COUNT(*) >= 5`.
- Vis aldri enkeltsvar, fritekst eller `innsending_id`.
- Ikke publiser fortellingen på data.nav.no.

```python
from google.cloud import bigquery

# Prosjektet til teamet som kjører fortellingen
client = bigquery.Client(project="DERES-PROSJEKT")

uker = client.query(
    """
    SELECT DATE_TRUNC(innsendt_dato, ISOWEEK) AS uke,
           ROUND(AVG(rating_verdi), 2) AS snitt,
           COUNT(*) AS antall
    FROM `PROSJEKT.lumi.svarverdier`
    WHERE app = 'APP' AND survey_id = 'SURVEY' AND sporsmal_id = 'SPORSMAL'
      AND sporsmal_type = 'RATING'
    GROUP BY uke
    HAVING COUNT(*) >= 5
    ORDER BY uke
    """
).to_dataframe()
```

Spørringen kjører i prosjektet dere oppgir i `bigquery.Client(project=...)`. Bruk teamets eget prosjekt der, også når dere leser et view som et annet team har delt. `to_dataframe()` krever at pakken `db-dtypes` er installert.

NADA beskriver hvordan dere publiserer og oppdaterer fortellingen med en Naisjob, Airflow eller Union i [Datafortellinger](https://docs.knada.io/analyse/datafortellinger/).

### Sjekk at tabellene er oppdatert {#ferskhet}

Kjør fortellingen etter at nattens kjøring er ferdig, og sjekk `oppdatert_tidspunkt`. Gjør det samme i Airflow-jobber som leser tabellene:

```sql
SELECT 'svarverdier' AS tabell, DATETIME(MAX(oppdatert_tidspunkt), 'Europe/Oslo') AS oppdatert
FROM `PROSJEKT.lumi.svarverdier`
UNION ALL
SELECT 'innsendinger', DATETIME(MAX(oppdatert_tidspunkt), 'Europe/Oslo')
FROM `PROSJEKT.lumi.innsendinger`
```

Tidspunktene er i norsk tid. Er de ulike, kommer tabellene fra ulike kjøringer. Er de fra før kl. 01 i natt, har nattens kjøring ikke lyktes ennå. La fortellingen eller jobben stoppe eller vise et varsel i begge tilfellene.

## Endre eller stoppe eksporten {#stopp}

Lumi registrerer hvem som opprettet eksporten og hvem som sist lagret innstillingene, med tidspunkt for begge deler. Vi bruker Nav-identen deres eller e-postadressen hvis Nav-identen mangler. Opplysningene følger ikke med til BigQuery. Bytter dere datasett, beholder Lumi opplysningene om hvem som opprettet eksporten.

Under **Innstillinger** kan dere [endre utvalget av surveyer](#utvalg) og [velge fritekst per survey](#fritekst-valg). Velg **Lagre endringer** når dere er ferdige.

Bytter dere prosjekt eller datasett, sjekker Lumi det nye datasettet før endringen lagres og sletter deretter Lumis tabeller i det gamle. Tilgangene til de gamle tabellene forsvinner, og `innsending_id` får nye verdier.

**Stopp eksporten** sletter Lumis tabeller og innstillingene. Datasettet og viewene i det blir stående. Tilgangene til Lumis tabeller forsvinner, og views, dataprodukter, Metabase-spørsmål og datafortellinger som bruker tabellene, slutter å virke. Setter dere opp eksporten igjen senere, får `innsending_id` nye verdier.

Kan ikke Lumi slette tabellene med en gang, for eksempel fordi en kjøring pågår, viser siden **Lumi stopper eksporten** til Lumi er ferdig. Det tar som regel noen minutter. Til da kan dere ikke endre eksporten eller sette den opp igjen. Har Lumi mistet tilgangen til datasettet eller ikke fått slettet tabellene etter to døgn, gir Lumi opp. Tabellene forsvinner da av seg selv sju dager etter at Lumi sist skrev dem.

Når Lumi har stoppet eksporten, slettes innstillingene og opplysningene om de ansatte som lagret dem. Har eksporten kjørt, beholder Lumi teamnavnet og tidspunktet da siste kjøring startet. Dermed gjelder femminuttersgrensen også hvis dere starter eksporten på nytt.

## Når noe feiler {#feil}

Feil ved oppsettet står under **Dette må ordnes først**, og feil i en kjøring under **Dette stoppet siste kjøring**. Lumi prøver mislykkede kjøringer igjen automatisk, men feil dere må rette selv, går ikke over før dere har rettet dem.

| Melding | Hva dere gjør |
| :--- | :--- |
| **Prosjektet er ikke teamets eget** | Bruk prosjektet siden foreslår. Det er teamets prosjekt i Nais. |
| **Lumi finner ikke datasettet** | Sjekk navnet. [Opprett datasettet](#nytt-datasett) hvis det mangler. |
| **Lumi har ikke tilgang til datasettet** | [Sjekk datasettet og gi tjenestekontoen tilgang](#sql). |
| **Datasettet ligger i feil region** | Lag et nytt datasett i `europe-north1` med SQL-en. |
| **Datasettet mangler label for teamet** | Sjekk at datasettet bare brukes til Lumi før dere setter labelen `lumi-team` til teamnavnet. |
| **Datasettet er merket for et annet team** | Velg et eget datasett for teamet. |
| **Datasettet tar vare på slettede data for lenge** | Sjekk at datasettet bare brukes til Lumi før dere setter time travel til 48 timer i BigQuery. |
| **Datasettet har andre tabeller** | Bruk et eget datasett for Lumi, eller flytt tabellene Lumi ikke har laget. Views kan bli liggende. |
| **Datasettet har allerede en tabell som heter …** | Bruk et eget datasett for Lumi. Lumi overskriver ikke tabeller den ikke har laget. |
| **Lumi får ikke lage tabeller i datasettet** | [Sjekk datasettet og gi tjenestekontoen tilgang](#sql). |
| **Lumi fikk ikke sjekket prosjektet** | Prøv igjen om litt. Lumi fikk ikke slått opp prosjektet i Nais. |
| **BigQuery svarte ikke** | Prøv igjen om litt. |
| **Lumi fikk ikke kjøre eksporten** | Feilen er hos Lumi. Skjer den i en kjøring, får team eSyfo varsel. Skjer den ved oppsettet, skriv i #lumi. |
| **Lumi fikk ikke skrevet tabellene** | Dere trenger ikke gjøre noe. Feilen er hos Lumi, og team eSyfo får varsel. |
| **Lumi fikk ikke slettet den gamle tabellen fritekst** | De nye tabellene er oppdatert. Den gamle tabellen ligger fortsatt i datasettet. Kontroller hvem som har tilgang, og velg **Oppdater tabellene nå** for å prøve igjen. |
| **Noe gikk galt i Lumi** | Dere trenger ikke gjøre noe. Feilen er hos Lumi, og team eSyfo får varsel. |

Står eksporten fast, skriv i [#lumi på Slack](https://nav-it.slack.com/archives/C0AG2FKSSMD).

## Tabellene {#kolonner}

Lumi skriver to tabeller i datasettet. `innsendinger` har én rad per innsendt survey. `svarverdier` har én rad per svarverdi. En innsending med ett vurderingsspørsmål og to valgte alternativer på et flervalgsspørsmål gir én rad i `innsendinger` og tre i `svarverdier`.

Kolonnebeskrivelsene står også i skjemaet i BigQuery og vises på Datamarkedsplassen. Lumi kan legge til kolonner. Endringer som ville ødelagt spørringer, får et nytt tabellnavn.

### Felles kolonner

| Kolonne | Type | Innhold |
| :--- | :--- | :--- |
| `innsending_id` | STRING | Pseudonym ID for innsendingen. Den er lik i begge tabellene og mellom kjøringer, men blir ny når dere bytter prosjekt eller datasett, eller stopper eksporten og setter den opp igjen. Den er en annen enn ID-en i filene fra **Eksporter**. |
| `innsendt_tidspunkt` | TIMESTAMP | Når Lumi tok imot svaret, i UTC og rundet ned til hel time. |
| `innsendt_dato` | DATE | Datoen Lumi tok imot svaret, i norsk tid. Samme dag som dashboardet bruker. |
| `app` | STRING | Appen som sendte svaret. |
| `survey_id` | STRING | Survey-ID-en. |
| `survey_type` | STRING | `rating`, `topTasks`, `taskPriority`, `discovery` eller `custom`. |
| `survey_arkivert` | BOOLEAN | Om surveyen er arkivert i dashboardet nå. Dashboardet skjuler arkiverte surveyer som standard. |
| `enhetstype` | STRING | `mobile`, `tablet` eller `desktop`. |
| `skjemaversjon` | STRING | Fingeravtrykk av strukturen i surveyen. |
| `oppdatert_tidspunkt` | TIMESTAMP | Når Lumi skrev tabellen. Alle rader i tabellen fra samme kjøring har samme tidspunkt. |

### Tabellen `svarverdier`

Alle rader med samme `innsending_id` hører til én besvarelse. Sorter på `svar_nr` og deretter `valg_nr` for å lese svarene i innsendt rekkefølge.

| Kolonne | Type | Innhold |
| :--- | :--- | :--- |
| `svar_nr` | INTEGER | Plass i listen med innsendte svar, fra én. Plassen kan ha hull, for eksempel når et datosvar er utelatt. Alle valg i samme flervalgssvar har samme nummer. |
| `sporsmal_nr` | INTEGER | Plass i surveyversjonen brukeren svarte på, fra én. Tom når Lumi mangler rekkefølgen for den versjonen. |
| `sporsmal_id` | STRING | Spørsmålets ID (`fieldId`). Den er bare unik innenfor én app og én survey. |
| `sporsmal_tekst` | STRING | Den nyeste teksten for spørsmålet, slik dashboardet viser den. |
| `sporsmal_type` | STRING | `RATING`, `SINGLE_CHOICE`, `MULTI_CHOICE` eller `TEXT`. |
| `rating_verdi` | INTEGER | Svaret på et vurderingsspørsmål. NPS går fra 0 til 10, tommel er 1 (ned) eller 2 (opp), og emoji og stjerner går fra 1 til 5. |
| `rating_variant` | STRING | `emoji`, `stars`, `thumbs` eller `nps`. Kan mangle for gamle svar. |
| `rating_skala` | INTEGER | Antall trinn: 5 for emoji og stjerner, 2 for tommel og 11 for NPS. Kan mangle for gamle svar. |
| `valg_nr` | INTEGER | Plass i listen med innsendte valg, fra én. Bare for flervalg. |
| `valg_id` | STRING | ID-en til alternativet som ble valgt. |
| `valg_tekst` | STRING | Den nyeste teksten for alternativet. |
| `fritekst` | STRING | Fritekstsvaret med kjente mønstre for personopplysninger maskert. `NULL` når fritekst er av for surveyen. |
| `maskert` | BOOLEAN | Om Lumi har maskert noe i innsendingen. Bare fylt ut på rader med fritekstsvar når fritekst er på for surveyen. |

### Tabellen `innsendinger`

Én rad per innsending, det dashboardet kaller et svar. Bruk tabellen når dere teller svar eller regner ut andeler.

| Kolonne | Type | Innhold |
| :--- | :--- | :--- |
| `antall_svar` | INTEGER | Antall besvarte spørsmål i innsendingen, også fritekst og dato. |
| `har_fritekst` | BOOLEAN | Om innsendingen har minst ett fritekstsvar. Kolonnen er med også når fritekst er slått av. |
| `varighet_sekunder` | INTEGER | Sekunder fra surveyen ble vist til svaret ble sendt, rundet ned til hele sekunder. Tom når widgeten ikke sendte tiden. Widgeten sender den bare når det tok mellom ett sekund og 30 minutter. |

### Dette utelater Lumi

- URL og side
- nettleser (user agent)
- skjerm- og vindusstørrelse
- feilsøkingsdata (debug)
- Lumis interne ID-er
- tagger appen sender med (`tags` i konteksten)
- tagger dere har satt i dashboardet
- svar på datospørsmål

### Dette påvirker tallene {#tolkning}

- Spørsmål som ble hoppet over eller var skjult, gir ingen rad i `svarverdier`. Andeler regnet fra `svarverdier` gjelder dem som svarte på spørsmålet. Tabellene viser ikke hvor mange som så det.
- `antall_svar` teller alle besvarte spørsmål i innsendingen, også fritekst og dato.
- `survey_arkivert` viser om surveyen er arkivert i dag. Arkiverer dere en survey, blir verdien `true` for alle svarene på den, også de gamle.
- `sporsmal_tekst` og `valg_tekst` er den nyeste teksten. Endrer dere en tekst i surveyen, endres den på alle rader, også de gamle.
- `skjemaversjon` endres når spørsmål eller svaralternativer legges til, fjernes eller får ny type, men ikke når teksten endres. Den er tom for svar fra før Lumi begynte å lagre strukturen i surveyene.
- `innsending_id` får nye verdier når dere bytter prosjekt eller datasett, og når dere stopper eksporten og setter den opp igjen. ID-er dere har lagret andre steder, kan da ikke kobles til de nye.
- Gamle svar på vurderingsspørsmål kan mangle `rating_variant` og `rating_skala`.
- Med standardtekstene i widgeten er 1 «Veldig dårlig» og 5 «Veldig bra» på emoji-skalaen. Team kan bytte tekstene, så sjekk hva surveyen viser.
- Spørsmålstekst, svartekst og ID-ene i `survey_id`, `sporsmal_id` og `valg_id` er maskert med de samme mønstrene som fritekst. Et valgt alternativ er bare med når det står i listen over alternativer som fulgte med svaret. Mangler listen, for eksempel i svar fra eldre versjoner av widgeten, er ID-en med slik den ble sendt, maskert.
