---
title: Context og tags
---

# Context og tags

Konteksten forteller hvor og i hvilken situasjon brukeren svarte. Bruk `context.tags` hvis dere vil filtrere svarene i dashboardet. Hold person- og saksidentifikatorer utenfor `context`.

## Automatisk innsamling

Widgeten henter disse verdiene fra nettleseren:

| Felt | Type | Beskrivelse |
| :--- | :--- | :--- |
| `viewport` | `{ width, height }` | Størrelsen på nettleservinduet |
| `screenResolution` | `{ width, height }` | Skjermstørrelsen slik nettleseren oppgir den |
| `deviceType` | `"mobile" \| "tablet" \| "desktop"` | Anslag basert på nettleserens opplysninger om enheten. Vindusbredden brukes når enheten er ukjent |
| `userAgent` | `string` | User agent-strengen til nettleseren |

I forhåndsvisningen i Surveyverksted bestemmes `deviceType` ut fra bredden i `behavior.simulatedViewport`.

### Dette samles ikke inn automatisk

Widgeten samler aldri inn `url` av seg selv. `pathname` samles bare inn hvis dere slår på `collectLocation`. Grunnen er at dynamiske ruter kan inneholde identifikatorer, for eksempel `/sak/12345`.

## Samle inn `pathname` med `collectLocation`

For faste ruter kan dere sette `behavior.collectLocation` til `true`. På dynamiske ruter kan dere sende et mønster som skjuler saksnummeret.

```tsx
<LumiSurveyDock
  surveyId="min-app-tilbakemelding"
  survey={survey}
  transport={transport}
  context={{ pathname: "/sak/:id" }}
/>
```

## Forskjellen mellom `tags` og `debug`

| Felt | Bruk | Eksempel |
| :--- | :--- | :--- |
| `context.tags` | Filtrer svar under **Segmentering** i dashboardet. Velg verdier som går igjen i flere svar | `rolle: "arbeidsgiver"` |
| `context.debug` | Legg ved tekniske opplysninger for feilsøking. De lagres med svaret og er utelatt fra dashboardet og eksporten | `buildVersion: "2.4.1"` |

[Filtrer på segmenter i dashboardet](/dashboard/filtrering#segmentering).

## Komplett eksempel

```tsx
<LumiSurveyDock
  surveyId="dine-sykmeldte-tilbakemelding"
  survey={survey}
  transport={transport}
  context={{
    pathname: "/dine-sykmeldte",
    tags: {
      abTest: "A",
      rolle: "arbeidsgiver",
    },
  }}
/>
```

## Personvern

::: warning Ikke samle inn identifikatorer
- Bruk aldri person-ID, fødselsnummer eller behandlings-ID i `context`.
- Unngå `collectLocation: true` på dynamiske ruter med ID-er i URL-en.
- Lumi API maskerer kjente mønstre for personopplysninger i URL, pathname, tags og debug-data ved lagring. Se [hvilke felt Lumi maskerer](/referanse/sikkerhet#pii-feltdekning).
:::
