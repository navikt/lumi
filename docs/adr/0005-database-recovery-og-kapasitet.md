---
title: "ADR 0005: Akseptert databaseberedskap og kapasitetsgrenser"
status: Akseptert
date: 2026-08-28
---

# ADR 0005: Akseptert databaseberedskap og kapasitetsgrenser

- **Status:** Akseptert
- **Dato:** 2026-08-28. Valget om PITR er oppdatert 16. desember 2026.
- **Berører:** #484 (databaseberedskap), #507 (utrullingsklarhet) og #478 (automatisk retention)

## Kontekst

Lumi bruker én Cloud SQL-instans med PostgreSQL 17. Produksjonsmanifestet har
`tier: db-custom-1-3840`, automatisk diskvekst, `highAvailability: false` og
`pointInTimeRecovery: true`. Innsendinger, analyser og eksport deler
den samme databasen. Innsendinger bufres ikke dersom databasen er utilgjengelig.

NAIS dokumenterer at Cloud SQL-instansen som standard sikkerhetskopieres hver
natt, at syv automatiske sikkerhetskopier beholdes, og at det i tillegg tas en
daglig katastrofekopi fra GCP til et on-prem-miljø. Point-in-time recovery (PITR)
er ikke aktivert som standard for denne ressursmodellen.

En read-only produksjonsmåling 28. august 2026 viste:

- 27 571 lagrede feedbackrader
- eldste rad fra 28. januar 2026 og nyeste rad fra 27. august 2026
- omtrent 50 MB database og 11 MB i feedbacktabellen

Automatisk retention sletter svar eldre enn 12 måneder. Jobben kan slette
opptil fem grupper med 500 svar hver, de eldste først. Det går minst
24 timer mellom kjøringene.
Dette begrenser både datavekst og konsekvensen av en feil i slettejobben, men
erstatter ikke en recovery-beslutning.

Surveydata er nyttige analyse- og forbedringsdata, men ikke autoritative
saksbehandlings-, vedtaks- eller ytelsesdata. Tap er uønsket, men fører ikke til
feil utbetaling eller tap av en brukers rettigheter. Denne klassifiseringen er
avgjørende for beslutningen; endres den, skal ADR-en revurderes.

## Beslutning

### Gjenoppretting til valgt tidspunkt

Flere team deler nå databasen. Ved feil i en slettejobb eller en migrering
kan en nattlig kopi mangle svar som andre team har fått i løpet av dagen.
Vi velger derfor gjenoppretting til et bestemt tidspunkt (PITR) i produksjon,
med sju dagers lagring av transaksjonslogger. Velg siste verifiserte tidspunkt
før feilen og gjenopprett til en ny instans. Perioden er begrenset av hvilke
sikkerhetskopier og sammenhengende logger som faktisk finnes.

Vi beholder PostgreSQL 17, samme maskinstørrelse og én sone. Lagring av
transaksjonslogger kan påvirke kostnadene. Vi betaler fortsatt for én
instans i normal drift. Ved gjenoppretting koster den nye instansen ekstra
så lenge begge kjører. Følg opp kostnader og diskbruk etter aktivering.

### Recovery-mål

- **Mål-RPO: høyst 24 timer.** Hvis vi må bruke en planlagt backup,
  aksepterer vi tap av data skrevet etter den valgte backupen. Faktisk RPO skal
  beregnes og registreres i hendelsen.
- **Mål-RTO: høyst én arbeidsdag fra beslutningen om restore.** Dette er et
  internt mål, ikke en garanti fra NAIS eller Google Cloud. Faktisk RTO avhenger
  av tilgang, backupstatus, restorevarighet og nødvendig verifikasjon.
- Innsendinger som skjer mens databasen er utilgjengelig, eller etter siste
  gjenopprettede backup, kan gå tapt. Denne residualrisikoen aksepteres for Lumi
  så lenge dataklassifiseringen over er uendret.

Restore følger
[database-recovery-runbooken](https://github.com/navikt/lumi/blob/main/apps/lumi-api/docs/runbooks/database-recovery.md).
Ved mistanke om datakorrupsjon eller feilaktig sletting foretrekkes restore til
en ny instans for kontroll. Overskriving av produksjonsinstansen krever en
eksplisitt to-personers kontroll fordi all nyere data på mål-instansen erstattes.

### Målte stoppterskler

Før hver større onboarding-batch og minst månedlig under gradvis utrulling skal
teamet kontrollere de siste syv døgnene i Cloud SQL/Query Insights. Videre
utrulling stoppes og databasevalget revurderes dersom minst én av disse
tersklene nås:

- CPU er over 60 prosent sammenhengende i 30 minutter
- en pod har kø i innsendingspoolen ved hver måling i to minutter, eller
  snittiden for minst fem innsendinger de siste 15 minuttene holder seg over
  ett sekund i to minutter (`LumiSubmissionPressure`)
- en innsending feiler fordi den ikke får en tilkobling innen fristen på tre
  sekunder i `lumi-api-submission-pool`
- lagret radantall eller databasestørrelse overstiger ti ganger målingen over
  (275 710 rader eller 500 MB)
- en databasefeil gir tap som bryter mål-RPO eller mål-RTO
- databaseutfall gir en bruker- eller driftskonsekvens som teamet ikke lenger
  aksepterer
- dataklassifiseringen endres slik at surveydata blir forretningskritiske

Kontroller CPU i [Nais Console](https://console.nav.cloud.nais.io/team/team-esyfo/prod-gcp/cloudsql/lumi-api)
og bruk [Cloud SQL-målingene](https://docs.nais.io/persistence/cloudsql/how-to/database-observability/)
i Google Cloud Monitoring for hele perioden. Velg `cloudsql.googleapis.com/database/cpu/utilization`
for `lumi-api`. En verdi på 0,60 betyr 60 prosent. Sjekk varighet og hull i
serien. Et øyeblikksbilde viser ikke om grensen er passert i 30 minutter.

Den tidligere stoppgrensen på 70 av 100 forbindelser lå over det appen
alene kan bruke. Vi følger køen per pod i Prometheus. I produksjon kan fire podder med
tretten tilkoblinger hver bruke 52 tilkoblinger, eller 65 med en ekstra pod
under utrulling. Innsendingene kan derfor gå tom for tilkoblinger selv når
Cloud SQL har ledig kapasitet. Ved `LumiSubmissionFailure` følger dere
[veiledningen for innsendinger](https://github.com/navikt/lumi/blob/main/apps/lumi-api/docs/runbooks/submission-health.md)
og sjekker om `hikaricp_connections_timeout_total` økte i samme pool og tidsrom.

En terskel betyr ikke automatisk at HA er riktig tiltak. Teamet skal først
skille mellom utilstrekkelig tier, dyre spørringer, for mange forbindelser og
et faktisk behov for sonefailover eller finmasket recovery.

## Konsekvenser

### Positivt

- Dagens lave volum utløser ikke en udokumentert dobling av databasekostnaden.
- RPO, RTO og akseptert datatap er eksplisitt i stedet for implisitt.
- Gradvis utrulling får målbare stoppkriterier før én vCPU blir en flaskehals.
- Retention-jobben har en konkret recovery-prosedyre dersom feil data slettes.

### Negativt og residualrisiko

- En sonefeil eller vedlikehold kan gjøre hele Lumi utilgjengelig til instansen
  er tilbake; det finnes ingen standby-instans for automatisk failover.
- En planlagt backup kan være opptil ett døgn gammel. Hvis loggene mangler,
  kan siste brukbare tidspunkt være eldre enn ønsket.
- Restore er en manuell og potensielt destruktiv operasjon. Målet om én
  arbeidsdag er ikke verifisert som en plattformgaranti.
- Konsumentene har ingen varig kø. Innsendinger under et databaseutfall kan
  derfor forsvinne i stedet for å bli forsinket.

## Vurderte alternativer

### Regional HA

Vi beholder én sone. En standby-instans ville omtrent doble
instanskostnaden. Vurder regional HA på nytt hvis kravene til tilgjengelighet
endrer seg. Ved feilaktig sletting ville også en standby-instans få endringen.

### Bare nattlig backup

Dette var valget i august 2026. En nattlig kopi er fortsatt et alternativ
dersom tidspunktet vi vil tilbake til ligger utenfor perioden med
sammenhengende transaksjonslogger.

### Større tier før målt behov

Forkastet. Databasen er liten, disk vokser automatisk, og det foreligger ikke
målinger som viser CPU- eller forbindelsespress. Dyre spørringer skal
undersøkes før tier oppgraderes.

## Oppfølging

- Bruk recovery-runbooken ved databasehendelser og registrer faktisk RPO/RTO.
- Kontroller backupstatus og kapasitetsmålinger før større onboarding-batcher.
- Revurder ADR-en når en stoppterskel nås, etter en faktisk restore, eller når
  dataenes kritikalitet endres.
- En manifestendring som aktiverer HA, PITR eller ny tier skal være en separat,
  kostnadssynlig og reviewet beslutning.

## Kilder

- [NAIS: Cloud SQL/Postgres-reference](https://docs.nais.io/persistence/cloudsql/reference/)
- [NAIS: kostnadsoptimalisering for Cloud SQL](https://docs.nais.io/workloads/how-to/cost-optimization/)
- [Google Cloud: restore av PostgreSQL fra backup](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restoring)
