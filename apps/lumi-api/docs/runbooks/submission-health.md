# Submission health

Denne runbooken brukes for feil og avvisninger på Lumi sine tre
innsendingskanaler: `tokenx`, `azure` og `internal_proxy` (dev-proxyen). Den
brukes også når `lumi-api` eller `lumi-dashboard` ikke har tilgjengelige
replikaer, og når serverfunksjonene i `lumi-dashboard` feiler.

## Metrikken

`lumi_submissions_total` har kun to avgrensede labels:

- `channel`: `tokenx`, `azure` eller `internal_proxy`
- `outcome`: `created`, `duplicate`, `rejected` eller `failed`

Survey-ID, team og app finnes bevisst ikke i metrikken. Bruk strukturerte
logger for å finne den konkrete konsumenten etter at kanalen er identifisert.

## Første vurdering

1. Stans nye migreringer og behold eksisterende widgets uendret.
2. Finn kanalen og utfallet i Grafana:

   ```promql
   sum by (channel, outcome) (
     increase(lumi_submissions_total{app="lumi-api"}[15m])
   )
   ```

3. Sjekk om problemet startet samtidig med en Lumi-deploy eller en
   konsumentdeploy.
4. Søk i `lumi-api`-loggene på tidspunktet og kanalen. Loggene for vellykkede
   kall inneholder team, app og survey-ID; feilresponsen og exceptiontypen
   viser hvorfor et kall ble avvist eller feilet.

## Tolkning

| Utfall | Betydning | Tiltak |
| --- | --- | --- |
| `created` | Ny respons er lagret og svar er sendt til konsumenten | Ingen |
| `duplicate` | En retry traff samme dedupliseringsnøkkel; ingen ekstra rad ble opprettet | Forventet ved nettverksretry; undersøk kun ved kraftig økning |
| `rejected` | Autentisert kall ble avvist som 4xx, for eksempel rate limit, ugyldig payload, definisjonskonflikt eller et token hentet med client credentials uten rollen `access_as_application` | Finn konsument og valider survey-kontrakten. Mangler rollen, sjekk at appen står som inbound i `lumi-api` |
| `failed` | Behandlingen eller responsen traff en uventet intern feil | Stans utrulling og undersøk API, database og avhengigheter |

Ved `409 DefinitionConflict` følger du også
[runbooken for survey-definisjonskonflikter](./survey-definition-conflicts.md).

### 503 «Databasen svarer ikke akkurat nå»

API-et svarer 503 når et kall ikke fikk en databasetilkobling i tide, eller når
én spørring brukte lengre tid enn grensen. Ved innsending telles det som
`failed`. Får poolet ikke tilkobling fordi databasen er nede, gir det samme
svar.

| Pool | Brukes av | Tilkoblinger per pod | Venter på tilkobling | Grense per spørring |
| --- | --- | --- | --- | --- |
| `lumi-api-submission-pool` | Innsending | 4 (dev: 2) | 3 s | 3 s |
| `lumi-api-readiness-pool` | `/internal/isReady` | 1 | 0,5 s | Ingen |
| `lumi-api-pool` | Dashboard, Surveyverksted og analyse | 8 (dev: 4) | 5 s | 15 s |

Se på hver pod og pool for seg i Prometheus. `hikaricp_connections_active`
viser hvor mange tilkoblinger som er i bruk. `hikaricp_connections_pending`
viser hvor mange kall som venter på en tilkobling. En kort kø kan forsvinne
mellom to målinger. Sjekk derfor også om noen ventet så lenge at kallet feilet.

```promql
sum by (pod, pool) (increase(hikaricp_connections_timeout_total{app="lumi-api"}[5m]))
```

Hvis bare én pool har kø, se etter trege kall som bruker den. Ved kø i flere
pooler samtidig, sjekk også CPU og tilkoblinger i Cloud SQL.

Dev har den minste Cloud SQL-instansen, som tillater 25 tilkoblinger, og
setter mindre pooler med `LUMI_DB_MAIN_POOL_SIZE` og
`LUMI_DB_SUBMISSION_POOL_SIZE`. `DatabasePoolEnvTest` sjekker at alle poolene
i maks antall podder pluss én ekstra pod under utrulling holder seg under
grensen i både dev og prod. Øker dere antall replikaer eller poolstørrelsen,
eller bytter dere tier, må testen fortsatt passere.

Flyway og slettejobben bruker også `lumi-api-pool`, men uten grense per
spørring. Grensen gjelder hver spørring for seg, så et kall med flere
spørringer kan holde en tilkobling lenger enn grensen.

Poolene hindrer at tunge kall fra dashboardet tar alle tilkoblingene, men de
deler fortsatt databasens CPU. Innsendinger til samme survey venter dessuten
på hverandre, fordi de oppdaterer samme rad i `survey_definitions`. Kommer
503 ved innsending:

1. Står det `Readiness check failed: database not reachable` i loggene til
   `lumi-api`, er databasen nede. Følg da avsnittet under.
2. Ellers er databasen presset. Sjekk CPU og antall tilkoblinger for
   instansen i Cloud SQL, og se etter tunge spørringer i Query Insights.

## Kapasitet

Vent med nye team mens en kapasitetsalarm står. Sammenlign med siste deploy
og undersøk om flere apper rammes. Ta opp normal drift når alarmen er borte,
nye svar blir lagret og [stoppgrensene i ADR 0005](https://github.com/navikt/lumi/blob/main/docs/adr/0005-database-recovery-og-kapasitet.md)
er kontrollert.

### Antall svar og størrelse på databasen

Velg **prod-gcp** i Grafana Explore og kjør en øyeblikksspørring. Hver
API-pod måler den samme databasen ett minutt etter oppstart og deretter
hver time. Bruk den ferskeste målingen. Summerer dere podene, teller dere
de samme svarene flere ganger.

```promql
{namespace="team-esyfo",app="lumi-api",__name__=~"lumi_database_(size_bytes|feedback_rows_capped|overdue_rows_capped)"}
and on (pod) topk(1,
  lumi_database_sample_timestamp_seconds{namespace="team-esyfo",app="lumi-api"} > time() - 4500
)
```

- `lumi_database_feedback_rows_capped` teller alle lagrede svar. 275 711 betyr
  at grensen på 275 710 er passert. Tellingen stopper der.
- `lumi_database_size_bytes` er størrelsen på databasen fra
  `pg_database_size`. Sammenlign med 500 MB i ADR 0005. Diskbruken for hele
  Cloud SQL-instansen inkluderer også andre filer.
- `lumi_database_overdue_rows_capped` teller svar eldre enn tolv måneder.
  2 501 betyr at én daglig kjøring ikke kan slette alle. Ved gjentatte
  utslag sjekker dere [etterslepet etter hver kjøring](./automatic-retention.md#check-capacity-before-adding-teams).

Tomt resultat betyr at ingen pod har en gyldig måling fra de siste 75 minuttene.
Ved feil forkaster poden sin forrige måling. Sjekk `Database capacity sample unavailable`
i loggene og bruk [SQL-spørringen i driftsveiledningen](./database-recovery.md#verifiser-backup-og-omfang)
hvis dere trenger nøyaktige tall.

### Kapasitetsalarmer

- **LumiSubmissionPressure** krever to minutter med kø i innsendingspoolen
  eller en snittid over ett sekund for minst fem innsendinger i løpet av
  de siste 15 minuttene. Se på `hikaricp_connections_pending` per pod og
  `hikaricp_connections_timeout_total` som beskrevet over. Ved kø i én pod
  sjekker dere om én survey tar lang tid. Ved kø i flere pooler sjekker
  dere [CPU i Cloud SQL](https://console.nav.cloud.nais.io/team/team-esyfo/prod-gcp/cloudsql/lumi-api)
  og Query Insights. Ved høy svartid uten kø sjekker dere også Texas.
- **LumiSubmissionRateLimited** krever minst to målte 429-svar i et
  femminuttersvindu gjennom fem minutter. Sjekk `status="429"` i spørringen
  under. Sammenlign kanaler og se etter gjentatte forsøk fra samme app før
  dere vurderer å endre grensene. Dette måler kall som Ktor har knyttet til
  en innsendingsrute. Kall som blir stanset før ruting, kan mangle.
- **LumiTexasIntrospectionFailures** krever minst tre feil i løpet av ti
  minutter. Vilkåret må holde i to minutter. Se på
  `texas_introspection_http_requests_total` per pod, leverandør, status og
  utfall. En ugyldig tokenverdi teller ikke som driftsfeil. Sjekk Texas på
  berørte podder og driftsmeldinger fra Nais. Eskaler ved vedvarende feil.

Velg **prod-gcp** i Grafana Explore. Denne spørringen viser kall per rute og
status. Bruk samme utvalg med `_sum` delt på `_count` for snittid i sekunder.

```promql
sum by (route, status) (
  increase(ktor_http_server_requests_seconds_count{
    namespace="team-esyfo",app="lumi-api",method="POST",
    route=~"/api/(azure|tokenx)/v1/feedback"
  }[15m])
)
```

Vurder grensene på nytt etter en uke med kømålinger og ved større endringer
i trafikken. Bruk minst syv døgn. Sammenlign det tregeste kvarteret med
minst fem innsendinger, 429-svar og feil ved tokenkontroll med alarmgrensene.
Kortvarige topper og enkeltkall skal ikke gi et eget kapasitetsvarsel.

### Kontroller varslingen

1. Se etter reglene under [Alerts i Nais Console](https://console.nav.cloud.nais.io/team/team-esyfo/alerts)
   i `prod-gcp`. Sjekk `namespace: team-esyfo` på hver regel og Slack-kanalen
   for `prod-gcp` under **Settings → Slack Alert Channels**.
2. [Prometheus og Alertmanager](https://docs.nais.io/observability/alerting/reference/prometheusrule/)
   bruker denne rutingen. Unngå å opprette samme alarm fra en
   [mal i Nais APM](https://docs.nais.io/observability/apm/how-to/create-alerts/).
   For egne Grafana-regler bruker dere `team=team-esyfo`, `env=prod-gcp`
   og **Preview routing** med den automatisk opprettede varslingsregelen.
3. Kontroller mottak og stedfortreder i den avtalte driftsøvelsen i
   [#665](https://github.com/navikt/lumi/issues/665). Noter tidspunkt,
   mottak og hvem som fulgte opp. En riktig kanal i oppsettet alene
   bekrefter ikke at noen har mottatt et varsel.

## Bare en tilgjengelig replika

`LumiApiSingleAvailableReplica` varsler når bare én replika av `lumi-api`
har vært tilgjengelig i ti minutter. Vent med neste utrulling til minst to
replikaer er klare. Ved null replikaer overtar den kritiske alarmen under.

1. Se etter omstarter i Nais Console. Sjekk hendelsene på poden og noden.
   Feiler flere apper samtidig på samme node, ta med node og tidsrom til Nais.
2. Oppstartssjekken gir API-et rundt to minutter til å svare på
   `/internal/isAlive` før Kubernetes starter containeren på nytt. Skjer
   omstartene før første vellykkede sjekk, se hvor langt oppstarten kom
   og om prosessen fikk SIGTERM. Kontroller også Flyway og tilkoblingene.
3. Er prosessen i gang, men `/internal/isReady` feiler, sjekk databasen.
   Kontroller at begge replikaene tar imot trafikk når alarmen går over.

## Ingen tilgjengelige replikaer

`LumiApiNoAvailableReplicas` og `LumiDashboardNoAvailableReplicas` går når
`kube_deployment_status_replicas_available` har vært 0 i fem minutter.
Metrikken kommer fra Kubernetes, så alarmen går også når ingen kall kommer
fram til appen og `LumiSubmissionFailure` ikke kan gå.

- `lumi-api`: Innsendinger bufres ikke, så svar som sendes mens alarmen står,
  blir ikke lagret. `/internal/isReady` krever en databasetilkobling, så et
  databaseutfall gjør alle podene utilgjengelige samtidig.
- `lumi-dashboard`: Teamene kommer ikke inn i dashboardet. Innsendinger går
  direkte til `lumi-api` og påvirkes ikke.

Databasen har vedlikeholdsvindu søndag kl. 01–02 UTC, det vil si kl. 03 om
sommeren og kl. 02 om vinteren norsk tid. Vinduet er satt med `maintenance` i
`apps/lumi-api/nais/app/prod.yaml`. Databasen har ikke HA, så vedlikeholdet kan
gi et kort utfall der readiness feiler for alle podene i `lumi-api`. Alarmen går
bare hvis utfallet varer i fem minutter.

1. Stans videre utrulling og nye migreringer.
2. Se på podene i Nais Console eller med
   `kubectl get pods -n team-esyfo -l app=<app>` og `kubectl describe pod <pod>`.
   Se etter `CrashLoopBackOff`, `ImagePullBackOff`, `OOMKilled` og feilende
   readiness.
3. Står det `Readiness check failed: database not reachable` i loggene til
   `lumi-api`, sjekker du om utfallet startet i vedlikeholdsvinduet. Varer det
   lenger enn vinduet, eller startet det utenfor, følger du
   [runbooken for database recovery](./database-recovery.md).
4. Startet utfallet med en deploy, kjører du `deploy-api.yaml` eller
   `deploy-dashboard.yaml` manuelt fra `main` med `prod` som mål. Bruk hele
   SHA-en til en tidligere fungerende commit på `main` som `ref`. Siste
   CI-kjøring for push til `main` på den commiten må ha bestått. Uten
   `ref` velges commiten som startet kjøringen. Etter grønn CI og
   vellykket deploy til dev går versjonen automatisk til prod.
   Flyway-migreringer rulles ikke tilbake. Hver app har én deploykø per
   miljø med plass til én ventende deploy, og den som havner i køen sist,
   erstatter den som venter. En tilbakerulling som venter, kan derfor bli erstattet av et nytt
   push-deploy. Stans merging til `main` til tilbakerullingen er ferdig, og
   kontroller i GitHub Actions at prod-jobben i den manuelle kjøringen er
   fullført.
5. Når replikaene er tilbake, kontrollerer du `LumiSubmissionFailure` og
   `LumiSubmissionRejectionSpike`. Gjaldt alarmen `lumi-api`, noterer du når
   utfallet startet og sluttet, siden svar fra perioden mangler.

## Feil i serverfunksjonene til dashboardet

`LumiDashboardServerFunctionFailures` går når flere enn 20 kall til
serverfunksjonene i `lumi-dashboard` har feilet med 5xx de siste 15 minuttene,
og det har vart i to minutter. En sidevisning som feiler, gir seks til åtte
feilede kall, så alarmen krever omtrent tre slike sidevisninger. Teamene ser
feilmeldinger der dashboardet skulle vist data, og lagring kan feile.
Innsendinger går direkte til `lumi-api` og påvirkes ikke.

Når Nais svarer at brukeren mangler, får brukeren 403 med veiledning om
teamtilgang. `nais_api_user_not_found_total` teller disse oppslagene uten
treff i hurtigbufferen. Ved en brå økning, sjekk om kontoene synkroniseres
til Nais. Andre feil ved oppslaget gir fortsatt 503 og teller med i alarmen.

Alarmen bruker `lumi_dashboard_server_fn_5xx_failures_total`, som ikke har
labels. `lumi_dashboard_server_fn_failures_total` teller alle feilene, også
4xx, med to labels:

- `fn`: navnet på serverfunksjonen, for eksempel `fetchStatsServerFn`
- `status`: statusen feilen står for

Finn funksjonene og statusene i Grafana:

```promql
sum by (fn, status) (
  increase(lumi_dashboard_server_fn_failures_total{app="lumi-dashboard"}[15m])
)
```

Hver feil gir én linje i loggene til `lumi-dashboard` med meldingen
`Server function failed` og feltene `serverFn`, `status`, `errorName`,
`apiErrorType`, `durationMs` og `httpCall`. Feilmeldinger og input logges ikke.
Med `httpCall: true` er `status` HTTP-statusen kallet fikk. Med
`httpCall: false` kalte en side serverfunksjonen under serverrendering. Da er
`status` bare statusen feilen står for, og siden beholder sin egen.

| Status | Betydning | Tiltak |
| --- | --- | --- |
| 502 | `errorName: TypeError`: dashboardet nådde ikke `lumi-api`. `errorName: BadGatewayError`: `lumi-api` svarte med en feil uten Lumi API-ets feilformat, svarte 5xx om analyseprodukter eller BigQuery-eksport, eller sendte et svar som bryter kontrakten. `errorName: HttpStatusError`: token-utvekslingen (OBO) feilet, og loggen har også linjen `OBO token exchange failed` | Sjekk podene og loggene til `lumi-api`. Bryter svarene kontrakten, sjekk om en deploy av `lumi-api` eller dashboardet endret den |
| 503 | `lumi-api` svarte 503 med Lumi API-ets feilformat. Med `apiErrorType: DATABASE_UNAVAILABLE` svarte ikke databasen i tide | Følg avsnittet om 503 over |
| 500 | Med `errorName: ApiErrorException` svarte `lumi-api` 500 med Lumi API-ets feilformat. Med andre `errorName` oppsto feilen i dashboardet | Sjekk loggene til `lumi-api` eller dashboardet på tidspunktet, og om feilene startet med en deploy |

Alarmen teller ikke 4xx. De gjelder som regel én bruker eller én forespørsel,
for eksempel manglende tilgang eller ugyldig input.

Startet feilene med en deploy av dashboardet, ruller du tilbake slik punkt 4
under «Ingen tilgjengelige replikaer» beskriver.

## Verifikasjon etter retting

1. Kjør `pnpm test:full-chain` lokalt.
2. Kjør `/release-verification` i dev. Den oppretter en ny syntetisk survey-ID
   på formen `lumi-release-verification-YYYYMMDD-<kort-id>`.
3. Bekreft team-preflighten og send startproben. Dashboardet leser den eksakte
   receipt-raden tilbake fra Postgres via analytics-API-et.
4. Etter 15 minutter sender du sluttproben. Del rapportlenken eller last ned
   JSON-beviset når den kontrollerte dev-kjeden er `passed`.
5. Global feilrate og alarmer vurderes separat ved en faktisk hendelse. De er
   ikke del av den databaseforankrede release-rapporten, som eksplisitt viser
   `globalAzureHealth: not-assessed`.

Syntetiske survey-ID-er skal aldri gjenbrukes med en annen struktur. Dataene
kan arkiveres i dashboardet etter testen; de skal ikke slettes som del av
feilhåndteringen.

## Test reglene lokalt

Kjør fra roten av repoet med [promtool](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/)
installert. Testen bruker syntetiske tidsserier og sender ingen varsler.

```sh
dir=$(mktemp -d)
sed '1,/^spec:$/d;s/^  //' apps/lumi-api/nais/alerts/prod.yaml > "$dir/rules.yml"
cp apps/lumi-api/nais/alerts/tests/capacity.yml "$dir/"
promtool check rules "$dir/rules.yml" && promtool test rules "$dir/capacity.yml"
```
