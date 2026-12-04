---
title: Events
---

# Events

Widgeten kaller funksjonene i `events` blant annet når brukeren ser surveyen, svarer, sender inn eller går til en ny side. Funksjonene kan for eksempel sende hendelser til Amplitude eller logge feil ved lagring.

`events` er funksjoner og kan ikke sendes fra en serverkomponent i Next.js App Router. Bruk en egen fil med `"use client"`, se [Next.js App Router](/kom-i-gang/konfigurer-survey#next-js).

## Alle events

Send et `events`-objekt til `LumiSurveyDock`:

```tsx
<LumiSurveyDock
  surveyId="min-app-tilbakemelding"
  survey={survey}
  transport={transport}
  events={{
    onViewDock: (surveyId) => { /* ... */ },
    onAnswer: (questionId, value) => { /* ... */ },
    onSubmitStart: (submission) => { /* ... */ },
    onSubmitSuccess: (submission) => { /* ... */ },
    onSubmitError: (cause) => { /* ... */ },
    onValidationFailed: (missingQuestionIds) => { /* ... */ },
    onReset: () => { /* ... */ },
    onDismissalPersistFailed: (cause) => { /* ... */ },
    onStepChange: (visibleStepIndex, totalVisibleSteps) => { /* ... */ },
  }}
/>
```

## Event-referanse

### `onViewDock`

`LumiSurveyDock` kaller funksjonen hver gang panelet åpnes. Den minimerte knappen teller ikke som en visning.

`LumiSurveyInline` kaller funksjonen ved første visning eller tidligere hvis brukeren samhandler med surveyen. Se [Visning og svartid](/guider/inline-survey#visning-og-svartid).

Fra versjon 2.3.0 venter `LumiSurveyDock` til den har lest lagringen. Brukere på nav.no som ikke har samtykket til `surveys`, og alle brukere i apper uten Nav-dekoratøren som ikke setter `storageStrategy: "localStorage"`, ser bare den minimerte knappen. De teller ikke før de åpner surveyen selv. Regner dere svarandel mot antall visninger, får tallserien et brudd ved 2.3.0.

```ts
onViewDock?: (surveyId: string) => void;
```

### `onAnswer`

Kalles hver gang brukeren svarer på eller endrer svar på et spørsmål.

```ts
onAnswer?: (questionId: string, value: unknown) => void;
```

### `onSubmitStart`

Kalles når brukeren trykker **Send**, eller **Send tilbakemelding** i `LumiSurveyInline`, og innsendingen starter. Prøver widgeten
én gang til etter 429 eller 503, kalles den ikke på nytt.

```ts
onSubmitStart?: (submission: LumiSurveySubmission) => void;
```

### `onSubmitSuccess`

Kalles etter at innsendingen er ferdig uten feil.

```ts
onSubmitSuccess?: (submission: LumiSurveySubmission) => void;
```

### `onSubmitError`

Kalles én gang når innsendingen har feilet, etter et eventuelt nytt forsøk.
`cause` er feilen fra siste forsøk. Brukte forsøket mer enn ti sekunder, er
`cause` en `DOMException` med navnet `TimeoutError`. Med `{ endpoint }` er
`cause` en `LumiSurveyHttpError` med `status` når backenden svarte med en feil,
og en `TypeError` fra `fetch` når nettverket feilet.

```ts
onSubmitError?: (cause: unknown) => void;
```

### `onValidationFailed`

Kalles når brukeren prøver å sende inn uten å ha fylt ut alle påkrevde felt.

```ts
onValidationFailed?: (missingQuestionIds: string[]) => void;
```

### `onReset`

Gjelder `LumiSurveyDock`. Kalles når skjemaet nullstilles, for eksempel når brukeren lukker panelet med `resetOnClose: true`.

```ts
onReset?: () => void;
```

### `onDismissalPersistFailed`

Gjelder `LumiSurveyDock`. Kalles hvis widgeten ikke får lagret at brukeren har lukket eller besvart surveyen. Kalles også hvis widgeten ikke får fjernet en lagret lukking når brukeren åpner surveyen igjen eller ventetiden er over. Dette kan skje hvis samtykke mangler eller `localStorage` er utilgjengelig.

```ts
onDismissalPersistFailed?: (cause: unknown) => void;
```

### `onStepChange`

Kalles når stegvis visning initialiseres, også dersom velkomstsiden fortsatt
vises, og når brukeren går til en annen side. For `SurveyDocumentV1` er hvert
steg en synlig side. `totalVisibleSteps` er et estimat. Før brukeren har svart
på spørsmål som styrer `visibleIf`, kan tallet ta med sider som senere hoppes
over.

```ts
onStepChange?: (visibleStepIndex: number, totalVisibleSteps: number) => void;
```

## Brukseksempler

### Amplitude-logging

```tsx
import * as amplitude from "@amplitude/analytics-browser";

<LumiSurveyDock
  surveyId="soknad-kvittering"
  survey={survey}
  transport={transport}
  events={{
    onViewDock: (surveyId) => {
      amplitude.track("survey_viewed", { surveyId });
    },
    onSubmitSuccess: (submission) => {
      amplitude.track("survey_submitted", {
        surveyId: submission.surveyId,
      });
    },
    onSubmitError: (cause) => {
      amplitude.track("survey_submit_error", {
        error: String(cause),
      });
    },
  }}
/>
```

### Feilsøking av lagring

```tsx
<LumiSurveyDock
  surveyId="min-app-tilbakemelding"
  survey={survey}
  transport={transport}
  events={{
    onDismissalPersistFailed: (cause) => {
      console.warn("Kunne ikke lagre dismissed-tilstand:", cause);
      // Vurder å bytte til storageStrategy: "localStorage"
    },
  }}
/>
```

### Følg framdriften

```tsx
<LumiSurveyDock
  surveyId="lang-survey"
  survey={survey}
  transport={transport}
  behavior={{ showProgress: true }}
  events={{
    onStepChange: (step, total) => {
      console.log(`Steg ${step + 1} av ${total}`);
    },
    onValidationFailed: (missing) => {
      console.warn("Mangler svar på:", missing);
    },
  }}
/>
```

## TypeScript-interface

```ts
interface LumiSurveyEvents {
  onViewDock?: (surveyId: string) => void;
  onAnswer?: (questionId: string, value: unknown) => void;
  onSubmitStart?: (submission: LumiSurveySubmission) => void;
  onSubmitSuccess?: (submission: LumiSurveySubmission) => void;
  onSubmitError?: (cause: unknown) => void;
  onValidationFailed?: (missingQuestionIds: string[]) => void;
  onReset?: () => void;
  onDismissalPersistFailed?: (cause: unknown) => void;
  onStepChange?: (visibleStepIndex: number, totalVisibleSteps: number) => void;
}
```
