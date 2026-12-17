---
title: Sikkerhet og personvern
---

# Sikkerhet og personvern

Lumi har blant annet maskering av personopplysninger, grenser for hvor mange kall API-et tar imot, validering av inndata og tilgang i dashboardet avgrenset til team. Det reduserer risikoen, men dere har fortsatt ansvaret for å unngå personopplysninger i surveyen og konteksten. Hva det innebærer, står i [bruksvilkårene](/referanse/bruksvilkar).

## PII-maskering {#pii-maskering}

API-et maskerer kjente mønstre for personlig identifiserbar informasjon (PII) i fritekstsvar og utvalgte kontekstfelt. Maskeringen er mønsterbasert og garanterer ikke at alle personopplysninger blir fanget opp. Navn og vanlige adresser maskeres ikke. Fødselsnummer maskeres bare når kontrollsifrene er gyldige, og telefonnummer bare når de har åtte sifre og starter med 2–9.

| Mønster | Eksempel | Erstatning |
| :--- | :--- | :--- |
| Fødselsnummer | `01020349294` | `[FØDSELSNUMMER FJERNET]` |
| Nav-ident | `A123456` | `[NAVIDENT FJERNET]` |
| E-post | `test@nav.no` | `[E-POST FJERNET]` |
| Telefonnummer | `987 65 432` | `[TELEFON FJERNET]` |
| Kortnummer | `1234-5678-9012-3456` | `[KORTNUMMER FJERNET]` |
| Kontonummer | `1234.56.12345` | `[KONTONUMMER FJERNET]` |
| Hemmelig adresse | «hemmelig adresse» | `[HEMMELIG ADRESSE]` |

### Hvor og når maskering skjer {#pii-feltdekning}

| Felt | Ved lagring | Ved lesing | Merknad |
| :--- | :--- | :--- | :--- |
| Fritekstsvar (`answers[].value.text`) | PII-mønstre maskeres | PII-mønstre maskeres på nytt | Det eneste feltet med dobbel maskering |
| `context.url` | PII-mønstre maskeres i path, query-parametere og fragment | Ingen ekstra maskering | Maskeringen dekoder URL-verdier for å fange kodede mønstre |
| `context.pathname` | PII-mønstre maskeres etter URL-dekoding | Ingen ekstra maskering | Samle helst en statisk eller allerede renset path |
| `context.tags` | PII-mønstre maskeres i både nøkler og verdier | Ingen ekstra maskering | Bruk bare verdier med få varianter, aldri identifikatorer |
| `context.debug` | PII-mønstre maskeres rekursivt i nøkler og verdier | Ingen ekstra maskering | Vises ikke i dashboardet eller eksporten |
| `context.userAgent` | HTML fjernes, men PII-mønstre maskeres ikke | Ingen ekstra maskering | Sendes automatisk av widgeten og vises ikke i dashboardet eller eksporten |
| Surveydefinert metadata (`surveyId`, `fieldId`, spørsmålstekst/-beskrivelse og svaralternativenes ID/tekst) | PII-mønstre maskeres ikke | PII-mønstre maskeres ikke | Verdiene valideres, men må ikke inneholde personopplysninger. [BigQuery-eksporten](/dashboard/bigquery#tolkning) maskerer PII-mønstre i ID-ene og tekstene den tar med |
| Strukturerte svar (rating, valgte alternativ-ID-er og dato) | PII-mønstre maskeres ikke | PII-mønstre maskeres ikke | Bruk bare svarverdier som ikke identifiserer personen |

::: info Dobbel maskering
Dobbel maskering gjelder bare fritekstsvar. Kontekstfeltene som er markert i tabellen, maskeres ved lagring, men får ingen ny PII-kontroll ved lesing.
:::

## Hvem som svarte

Lumi API lagrer ikke hvem som svarte. Tokenet fra appens backend brukes til å sjekke at kallet kommer fra en app med tilgang. Lumi API holder resultatet av tokenkontrollen i minnet og kan gjenbruke det i opptil fem minutter. Utløpte resultater fjernes når API-et slår dem opp eller legger et nytt resultat i minnet. Når tokenet sier hvem brukeren er, bruker API-et en nøkkelbasert hash (HMAC) av brukerens ID for å telle innsendinger per bruker. Hver instans lager en tilfeldig nøkkel ved oppstart. Nøkkelen og tellerne finnes bare i minnet.

Når en intern app bruker on-behalf-of (OBO), kan tokenet inneholde Nav-ident, navn og e-postadresse for den ansatte som er logget inn. Disse opplysningene følger med i resultatet av tokenkontrollen og ligger i minnet like lenge. Lumi API lagrer ikke disse opplysningene sammen med svaret. Henter appen tokenet med client credentials, sier ikke tokenet hvem brukeren er. Se [OBO eller client credentials](/kom-i-gang/koble-til-backend#obo-eller-client-credentials).

Hvert svar lagres med team, app, tidspunkt og konteksten widgeten sender, som enhetstype, skjermstørrelse og user agent. I små brukergrupper kan dette til sammen gjøre det mulig å kjenne igjen hvem som har svart.

## Søk i dashboardet

Unngå personopplysninger i søk. Søkeord og fraser vises i adressefeltet og kan bli liggende i nettleserhistorikken. Fjern søket før dere deler en lenke. Dashboardet sender søket i forespørselskroppen når det henter eller eksporterer svar. Det fjerner også søkeparametrene fra sporingen av sidevisninger.

## Lagringstid og sletting {#lagringstid}

- Svar slettes automatisk når de er eldre enn tolv måneder. Jobben sletter opptil 2 500 svar i døgnet for alle team til sammen. De eldste svarene slettes først. Er det flere enn 2 500 svar som har passert tolv måneder, blir resten liggende til en senere kjøring.
- Svar dere sletter i dashboardet, slettes fra databasen med en gang.
- Surveydefinisjonen, altså spørsmålene og svaralternativene, slettes ikke automatisk.
- Har dere satt opp [BigQuery-eksport](/dashboard/bigquery), har Lumi en kopi av svarene i teamets datasett. Sletter dere et svar i dashboardet, forsvinner det fra kopien innen noen minutter når kjøringen lykkes. Hvordan sletting, time travel og utløp virker der, står i [Teamets ansvar](/dashboard/bigquery#ansvar).

### Opplysninger om ansatte {#opplysninger-om-ansatte}

Lumi kan lagre Nav-identen eller e-postadressen til den som gjorde en endring. Den automatiske slettejobben for svar fjerner ikke disse opplysningene. De kan derfor bli liggende etter at det siste svaret er slettet.

| Hvor | Hva lagres? | Hvordan sletter dere det? |
| --- | --- | --- |
| Utkast i Surveyverksted | Hvem som opprettet utkastet og hvem som sist endret det | **Slett surveyen** fjerner utkastet og alle delte versjoner for hele teamet. Svar i dashboardet og kode i appen blir liggende. |
| Delte versjoner i Surveyverksted | Hvem som opprettet hver versjon. Dere ser dette under **Opprettet av**. | Versjonene slettes sammen med utkastet. Dere kan ikke slette én versjon for seg. |
| Markører i dashboardet | Dato, tekst og hvem som laget markøren | Finn markøren i lista **Markører**. Velg **Slett** og deretter **Bekreft slett**. |
| Arkivering i dashboardet | Tidspunkt og hvem som arkiverte surveyen | [**Gjenopprett**](/dashboard/visninger#arkiverte) fjerner begge opplysningene og gjør surveyen synlig igjen. |
| BigQuery-eksport | Hvem som opprettet eksporten, hvem som sist lagret innstillingene og når | Opplysningene fjernes fra Lumi-databasen når Lumi har [stoppet eksporten for hele teamet](/dashboard/bigquery#stopp). |

Velger dere [**Slett alle svar**](/dashboard/visninger#tilbakemeldinger) i dashboardet, slettes også markørene og arkiveringsopplysningene for surveyen. Utkastet og de delte versjonene i Surveyverksted blir liggende.

For det eldre analyseproduktet kan Lumi ha lagret hvem som opprettet eller endret produktet og utkastet, hvem som validerte utkastet og hvem som publiserte en versjon. Endringshistorikken viser hvem som gjorde hva og når. Dere kan ikke redigere eller slette historikken i dashboardet.

Trenger dere å fjerne en ansattopplysning uten å slette innholdet, eller finner dere ikke lenger surveyen i dashboardet? Kontakt team eSyfo i [#lumi på Slack](https://nav-it.slack.com/archives/C0AG2FKSSMD). Oppgi team, miljø og hvilken del av Lumi det gjelder. Hold personopplysninger og svarinnhold utenfor kanalen.

### Driftslogger og sikkerhetskopier

Team eSyfo har [ansvaret for innholdet i applikasjonsloggene](https://docs.nais.io/legal/nais-pvk/) fra API-et og dashboardet. Lumi sender loggene til [Grafana Loki](https://docs.nais.io/observability/logging/how-to/loki/) og [nav-logs](https://docs.nais.io/observability/logging/how-to/nav-logs-dashboards/). Tilgang til dashboardet gir ikke i seg selv tilgang til loggene. For nav-logs kreves det egne tilganger som dere kan be personallederen om. Sletting av svar endrer ikke driftsloggene.

[Nais beskriver standardoppsettet for Cloud SQL](https://docs.nais.io/persistence/cloudsql/reference/#automated-backup) med nattlig sikkerhetskopiering og sju automatiske kopier. Nais tar også en daglig katastrofekopi utenfor Google Cloud. Et slettet svar kan derfor fortsatt finnes i kopier. Antallet automatiske kopier i Cloud SQL sier ikke hvor lenge katastrofekopiene oppbevares.

## Små utvalg i dashboardet

Dashboardet viser statistikk også når utvalget har 1–4 svar. Med så få svar kan ett enkelt svar gi store utslag, så tolk små utvalg varsomt.

## Rate limiting

API-et begrenser antall kall på flere nivåer for å hindre misbruk:

| Kategori | Grense | Beskrivelse |
| :--- | :--- | :--- |
| Innsending | 100 req/min | Per kaller-app |
| Innsending (per bruker) | 15 req/min | Per hashet sluttbruker innenfor samme kaller-app |
| Analyse | 300 req/min | Per kallende klient og bruker |
| Eksport | 30 req/min | Per kallende klient og bruker |
| Endringer i BigQuery-eksport | 20 req/min | Per kallende klient og bruker, i tillegg til grensen for analyse |
| Avvist eksportautentisering/-autorisasjon | 30 forsøk/min | Per kilde-IP |
| Global | 10 000 req/min | Per kilde-IP |

I dev går innsendinger fra apper i tenanten `trygdeetaten.no` via `lumi-submission-proxy`. Da gjelder grensen for innsending for proxyen samlet, og grensen per bruker brukes ikke.

Et token hentet med client credentials sier ikke hvem brukeren er. Da gjelder ikke grensen per bruker, og én bruker kan bruke opp hele grensen for appen.

::: details Slik telles analyse- og eksportkall
Gyldige kall telles per kallende klient og per pseudonymisert bruker. Eksportkall reserverer i tillegg en plass per kilde-IP før autentiseringen. Plassen gis tilbake når kallet er godkjent, mens avviste kall beholder den. Kilde-IP er socket-adressen til den som kaller. Forwarding-headere som `X-Forwarded-For` brukes ikke.
:::

## Inndatavalidering

Alle innsendinger valideres strengt i API-et før lagring. API-et sjekker lengde og format på alle relevante felt, krever `https` i URL-er, validerer formatet på pathname og begrenser størrelsen og dybden på `debug`-objektet.

Sender appens backend ugyldig payload, blir innsendingen avvist med en tydelig valideringsfeil før noe lagres. Oppsettet av backend står i [Koble til backend](/kom-i-gang/koble-til-backend).

## Penetrasjonstest

Team SåPe, Navs interne team for sikkerhetstesting, gjorde en penetrasjonstest av Lumi i februar 2026. Det var en whitebox-test med gjennomgang av kildekoden i både backend og frontend.

::: tip Hovedresultat
Testen fant ingen sårbarheter med høy eller kritisk alvorlighetsgrad. Grunnleggende sikkerhetsmekanismer som autentisering og autorisasjon fungerer etter hensikten.
:::

Ifølge rapporten beskytter Reacts automatiske escaping mot XSS, og Lumi har i tillegg tiltak mot CSV-injeksjon. Testen ga til sammen 5 funn: 2 med middels alvorlighetsgrad og 3 informasjonelle. Alle funnene var utbedret i mars 2026.

Etter testen ble blant annet inndatavalideringen i API-et strammet inn. Kontekstfelt blir nå HTML-sanert før lagring, og dashboardet viser bare gyldige `https://*.nav.no`-lenker som klikkbare.

## Risiko- og sårbarhetsanalyse (ROS)

ROS-analysen for Lumi blir oppdatert ved vesentlige endringer.

[Åpne ROS-analysen](https://apps.powerapps.com/play/e/default-62366534-1ec3-4962-8869-9b5535279d0b/a/f8517640-ea01-46e2-9c09-be6b05013566?tenantId=62366534-1ec3-4962-8869-9b5535279d0b) (krever Nav-innlogging).
