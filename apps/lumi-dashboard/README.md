# Lumi Dashboard

> 📖 **Bruker dashboardet?** Se [Dashboard-dokumentasjonen](https://navikt.github.io/lumi/dashboard/tilgang) for tilgang og bruk.

Analyse-dashboard for Lumi survey-data. Bygget med TanStack Start.

## Kom i gang

```bash
# Forutsetninger: Node.js 26.15.0 eller nyere i 26-serien

# 1. Klon og installer
git clone https://github.com/navikt/lumi.git
cd lumi
pnpm install

# 2. Sett miljøvariabler (valgfritt – default fungerer lokalt)
export LUMI_API_URL=http://localhost:8080

# 3. Start dev-server
pnpm run dev
# Åpne http://localhost:3000
```

## Egenskaper

- 📊 **Dashboard** - Visuell oversikt med grafer og statistikk
- 📈 **Grafer** - Fordeling av rating, tidslinje, topp apper
- 🔍 **Avansert filtrering** - Dato, team, app, fritekstsøk, tags
- 📤 **Eksport** - Nedlasting som CSV, JSON og Excel
- 🔒 **Beskyttelse av sensitive data** - PII maskeres automatisk av backenden
- 🎨 **Aksel** - NAV designsystem

## Teknologistack

- **TanStack Start** - Fullstack React-rammeverk
- **TanStack Router** - Type-safe routing
- **TanStack Query** - Håndtering av server state
- **@navikt/ds-react** - NAV Aksel-komponenter
- **Recharts** - Grafer og visualisering
- **@navikt/oasis** - Azure AD-autentisering

## Sider

| Rute        | Beskrivelse                                 |
| ----------- | ------------------------------------------- |
| `/`         | Dashboard med oversiktsgrafer og statistikk |
| `/feedback` | Detaljert tabell med filtre                 |
| `/export`   | Eksport i ulike formater                    |

## Utvikling

### Forutsetninger

- Node.js 26.15.0 eller nyere i 26-serien
- [pnpm 12 med lesetilgang til GitHub Packages](../../README.md#utvikling)

### Oppsett

```bash
# Kjør fra repo-roten

# Installer avhengigheter
pnpm install

# Start dev-server
pnpm run dev

# Bygg for produksjon
pnpm --filter lumi-dashboard run build

# Start produksjonsserver
pnpm --filter lumi-dashboard run start
```

### Miljøvariabler

| Variabel             | Beskrivelse                              | Standard                                     |
| -------------------- | ---------------------------------------- | -------------------------------------------- |
| `LUMI_API_URL`       | URL til backend-API                      | `http://localhost:8080`                      |
| `LUMI_API_AUDIENCE`  | Azure AD-audience for OBO                | `api://dev-gcp.team-esyfo.lumi-api/.default` |
| `NAIS_CLUSTER_NAME`  | NAIS cluster (aktiverer auth)            | -                                            |
| `VITE_LUMI_RELEASE`  | Git-SHA som identifiserer frontend-bygg  | -                                            |

## Browser-observability

Dashboardet sender tekniske nettlesersignaler til NAIS APM fra de ordinære
dev- og prod-ingressene. Lokal utvikling og demo med mockdata sender ingenting.

- App, team, miljø og eksakt Git-SHA følger hvert signal.
- Side-ID-er bruker et lukket sett med rutemaler. Query-parametre, fragmenter og
  dynamiske prosjekt- og revisjons-ID-er eksporteres ikke.
- Console-logger, brukerkontekst, tracing, session replay og skjermbilder er
  deaktivert. Uventede feil sendes med generiske tekster.
- Alle tekniske nettlesersesjoner samples fordi trafikken er lav. En session-ID
  er en kortlivet teknisk korrelasjonsnøkkel, ikke en brukeridentitet.
- Produksjonsbygg publiserer sourcemaps sammen med versjonerte assets på NAV CDN.

## Deploy

Deployes til NAIS via GitHub Actions.

### URLs

- **Dev**: https://lumi-dashboard.ansatt.dev.nav.no
- **Prod**: https://lumi-dashboard.ansatt.nav.no

## Authentication

Bruker Wonderwall + Azure AD for autentisering:

1. Bruker åpner appen
2. Wonderwall stopper og videresender til Azure AD-innlogging
3. Etter innlogging legger Wonderwall token på requests
4. Appen validerer token og bytter til OBO-token for å kalle backenden

## Prosjektstruktur

```
app/
├── routes/             # TanStack Router-ruter
│   ├── index.tsx       # Dashboard-side (entry)
│   └── feedback.tsx    # Tilbakemeldingsside (tabell)
├── components/
│   ├── dashboard/      # Dashboard-komponenter
│   │   ├── views/      # Views per survey-type
│   │   │   ├── Overview/       # Default "alle surveys"-view
│   │   │   ├── TopTasks/       # Top Tasks-survey
│   │   │   ├── Discovery/      # Discovery-survey
│   │   │   ├── TaskPriority/   # Task Priority-survey
│   │   │   └── Rating/         # Rating/Custom-survey
│   │   ├── DashboardComponents/
│   │   ├── StatsCards/
│   │   └── FieldStats/
│   ├── feedback/       # Tilbakemeldingstabell og relatert
│   └── shared/         # Felles utiler og grafer
├── hooks/              # Custom TanStack Query-hooks
├── types/              # TypeScript-grensesnitt og Zod-schema
├── server/             # Server-side logikk og API-kall
├── styles/             # Global CSS og tokens
└── mock/               # MSW mock-data og handlers
```


## Integritet for filer fra CDN

Produksjonsbygget beregner SHA-384 av ferdig JS og CSS før opplasting.
Serveren leverer kontrollsummene i HTML med samme nonce som resten av siden.
Inngangsfilen, stilarket og forhåndslastede moduler har SRI-attributter.
Et [importkart med integritetsdata](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap#integrity_metadata_map)
dekker også moduler som nettleseren først henter når brukeren bytter side.
Denne kontrollen av dynamiske importer krever Chrome eller Edge 127,
Firefox 138 eller Safari 18 eller nyere. Eldre nettlesere kan overse kartet.

Vi samler CSS i ett stilark fordi Vite ellers legger til stilark uten
kontrollsum ved navigasjon. JavaScript er fortsatt delt per rute.
`pnpm run test:integrity` bygger dashboardet med testdata og bruker Chromium
mot lokale kopier av CDN-filene. Testene kontrollerer at dashboardet virker
og at nettleseren avviser endringer i inngangsfilen, stilarket og en modul
som hentes ved navigasjon. Kjør dem også når TanStack eller Vite oppgraderes.
