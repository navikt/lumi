# Local development scripts

## Full-chain-demo med ekte widget

`docker-compose.yml` starter hele den lokale kjeden:

```text
localhost:3001 (testbenk + lumi-survey)
  -> submission-proxy
  -> lumi-api
  -> Postgres
  -> localhost:3000 (dashboard uten mock-data)
```

### Oppstart

Forutsetninger er Docker og en GitHub Packages-token i `NPM_AUTH_TOKEN`.
Tokenet sendes som en BuildKit-secret og lagres ikke i image-lagene. De lokale
image-filene bruker offentlige Chainguard-basebilder, så NAV-registertilgang er
ikke nødvendig:

```bash
export NPM_AUTH_TOKEN="$(gh auth token)"
```

Start alt fra repo-roten:

```bash
pnpm run local:up
```

Første bygg laster ned Node-/JVM-avhengigheter og tar noen minutter. Når
containerne er klare:

1. Åpne <http://localhost:3001>.
2. Velg et scenario og send inn widgeten nederst til høyre.
3. Bruk «Åpne resultat i dashboard» eller gå til <http://localhost:3000>.
4. Velg teamet `local-dev` og surveyen med prefiks `local-demo-`.

PostgreSQL 18 lagrer data i Docker-volumet `lumi-postgres-18-data`. Dataene
overlever vanlig omstart. Første oppstart etter overgangen fra 17 gir en tom
database. Det gamle volumet `lumi-postgres-data` ligger urørt. Skal dere
beholde lokale data, ta en logisk sikkerhetskopi med `pg_dump` på 17 og
les den inn i en ny database på 18 med `pg_restore`. Ikke koble det gamle
datavolumet direkte til 18.
Ingen seed-data er nødvendig; hver ekte innsending blir demoens datagrunnlag.

### Dekningsmatrise

Hvert scenario bruker en egen, stabil `surveyId` slik at API-ens immutable
definisjonskontroll også testes. Testbenken dekker:

| Scenario | Surveytype | Felt/variant |
| --- | --- | --- |
| Rating · emoji | `rating` | `rating/emoji`, `text`, `visibleIf` |
| Rating · eksisterende flat konfigurasjon | `rating` | `LumiSurveyConfig`, `rating/emoji`, `text`, `visibleIf` |
| Rating · tommel | `rating` | `rating/thumbs`, `text` |
| Rating · stjerner | `rating` | `rating/stars`, `text` |
| Rating · NPS | `rating` | `rating/nps`, `text` |
| Discovery | `discovery` | `text`, `singleChoice` |
| Top Tasks | `topTasks` | `singleChoice`, `text`, branching/early submit |
| Task Priority · avkryssing | `taskPriority` | `multiChoice/checkbox` |
| Task Priority · komboboks | `taskPriority` | `multiChoice/combobox` |
| Custom · feltmatrise | `custom` | `text`, `singleChoice`, `multiChoice` |
| Pages · flere spørsmål | `custom` | `SurveyDocumentV1`, `pages`, samlet validering, `visibleIf` |

### Lokal auth

API, proxy og dashboard krever eksplisitt `LUMI_LOCAL_AUTH_BYPASS=true` i
Compose. Bypassen aktiveres bare uten `NAIS_CLUSTER_NAME`; proxyen og API-et
nekter å starte lokalt uten opt-in. Dashboardet sender en ikke-hemmelig
`Bearer local-dev` til API-ets lokale auth-realm. Dette oppsettet må aldri
eksponeres utenfor lokal maskin. Compose binder derfor alle publiserte porter
til `127.0.0.1`.

### Teardown

```bash
pnpm run local:down   # behold data
pnpm run local:reset  # slett også Postgres-volumet
```

### Automatisert fullkjede

Den samme stakken inngår nå i merge-gaten. Playwright sender både fra den
lokale testbenken og fra dashboardets dev-only release-rigg. Legacy-scenarioet
forhåndssender schema v1 gjennom samme proxy før dagens flate widget sender en
kompatibel schema-v2 på samme survey-ID. Begge innsendingene og resten av
matrisen bindes til eksakt receipt ved tilbake-lesing i dashboardet:

```bash
export NPM_AUTH_TOKEN="$(gh auth token)"
pnpm run test:full-chain
```

Kommandoen bruker Compose-prosjektet `lumi-full-chain-smoke`, oppretter et eget
databasevolum og rydder kun dette prosjektet etter kjøringen. Ved feil skrives
containerloggene før opprydding. Hvis en standardport allerede er opptatt, kan
alle host-portene overstyres uten å endre containertrafikken:

```bash
LUMI_API_HOST_PORT=18080 \
LUMI_SUBMISSION_PROXY_HOST_PORT=18081 \
LUMI_DASHBOARD_HOST_PORT=13000 \
LUMI_DEMO_HOST_PORT=13001 \
LUMI_POSTGRES_HOST_PORT=15432 \
pnpm run test:full-chain
```

### Verifiser den publiserbare pakken

Workspace-importer kan skjule manglende exports, typer, CSS eller runtime-
avhengigheter. Denne testen pakker `@navikt/lumi-survey` og installerer
tarballen i en midlertidig, frittstående React/Vite-konsument. Kjør ordinær
`pnpm install` først slik at den låste dependency-storen er fylt med GitHub
Packages-avhengighetene; manglende offentlige transitive pakker kan hentes uten
at pakketokenet sendes videre til verifikasjonsskriptet:

```bash
pnpm run verify:lumi-survey-consumer
```

Testen kjører i både CI og publish-workflowen.

## Local end-to-end submission flow

Test the **whole** Lumi submission chain locally — widget-shaped payload → API
parsing → v1/v2 dispatch → immutable definition + deduplication → Postgres
persistence — without any real TokenX/Azure token.

This works because lumi-api runs in **local mode** when `NAIS_CLUSTER_NAME` is
absent **and** `LUMI_LOCAL_AUTH_BYPASS=true` is set: submission auth is disabled
entirely — the plugin assigns a mock identity (`team=local-dev`) *without inspecting
the `Authorization` header at all*. The smoke test still sends `Bearer local-dev`,
but no token is actually required. Both `docker compose` and `./gradlew run` set the
flag for you; the bypass is **fail-closed**, so if the flag is missing in local mode
the app refuses to start. Deployed environments always have `NAIS_CLUSTER_NAME`, so
the bypass never activates there. See
`apps/lumi-api/src/main/kotlin/no/nav/lumi/config/auth/SubmissionAuthPlugin.kt` and
`config/ServerEnv.kt`.

### Steps

**Option A — API-stack in containers:**

The local-only image uses Chainguard's public non-root JRE. The deployed image
continues to use NAV's private, versioned JRE.

```bash
docker compose up -d --build postgres api
./scripts/lumi-local-smoke.sh         # waits for the API, then runs the flow
```

**Option B — database in a container, API on the host (faster iteration):**

```bash
docker compose up -d postgres
cd apps/lumi-api && ./gradlew run     # Flyway migrates on boot
./scripts/lumi-local-smoke.sh         # in another terminal
```

Ved portkollisjon må både den publiserte Compose-porten og API-ens
databaseport peke på samme alternative port:

```bash
export LUMI_POSTGRES_HOST_PORT=15432
docker compose up -d postgres
(cd apps/lumi-api && DB_PORT="$LUMI_POSTGRES_HOST_PORT" ./gradlew run)

# Fra repo-roten i et annet terminalvindu:
LUMI_POSTGRES_HOST_PORT=15432 ./scripts/lumi-local-smoke.sh
```

Both give "local mode" (auth disabled). The API reads `DB_*` env vars, so the
container points at the `postgres` service while the host falls back to
`localhost:5432`.

The smoke test walks the full rollout lifecycle on a single `surveyId` and
prints the resulting DB rows:

| Scenario | Expected |
| --- | --- |
| Legacy `schemaVersion: 1` submission | `201 Created` — existing widgets still work; registers an `auto` definition |
| `schemaVersion: 2` compatible takeover | `201 Created` — definition promoted `auto` → `api` |
| Same `deduplicationKey` again | `200 OK` (deduplicated, no new row) |
| Structural change, same `surveyId` | `409 Conflict` (immutable definition guard) |

> Krever som standard at port `5432` er ledig. Option A trenger bare
> `LUMI_POSTGRES_HOST_PORT`; for Option B må `DB_PORT` i den host-kjørte API-en
> ha samme verdi, som vist over.

### Manual curl

`fixtures/v2-feedback.example.json` is a ready-to-send v2 payload:

```bash
curl -X POST http://localhost:8080/api/tokenx/v1/feedback \
  -H 'Authorization: Bearer local-dev' \
  -H 'Content-Type: application/json' \
  --data-binary @scripts/fixtures/v2-feedback.example.json
```

### Teardown

```bash
docker compose down          # stop Postgres, keep data volume
docker compose down -v       # also drop the data volume (fresh schema next time)
```
