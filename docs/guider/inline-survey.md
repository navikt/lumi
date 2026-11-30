---
title: Vis surveyen ved innholdet
---

# Vis surveyen ved innholdet

Bruk `LumiSurveyInline` når spørsmålet gjelder noe bestemt på siden, for eksempel resultatet fra en kalkulator. Komponenten finnes fra versjon 2.6.0 av `@navikt/lumi-survey`.

I Surveyverksted velger den som lager surveyen, **Ved innholdet** under **Visning**, og kan skrive hvor surveyen skal stå. Valget og plasseringen står på versjonssiden sammen med et eksempel med `LumiSurveyInline`. Eksempelet setter `surface: "inline"` i `context.tags`, og `placement` med et kort navn laget av plasseringen. Valget og plasseringen følger ikke med i den kopierte TypeScript-filen, så appen bestemmer selv hvilken komponent den bruker, og hvor den står. Se [Hvor og når brukeren ser surveyen](/kom-i-gang/lag-survey#visning).

## Sett inn komponenten

[Installer widgeten og importer stilarkene](/kom-i-gang/installer-widget). Legg surveyen der brukeren skal svare.

```tsx
import { LumiSurveyInline } from "@navikt/lumi-survey";
import { survey } from "./survey";

export function KalkulatorSide() {
  return (
    <>
      <Kalkulator />
      <LumiSurveyInline
        surveyId="kalkulator-tilbakemelding"
        survey={survey}
        transport={{ endpoint: "/api/lumi/feedback" }}
      />
    </>
  );
}
```

Bruk surveyen dere kopierte fra Surveyverksted, og endepunktet i appens egen backend. I [Next.js App Router](/kom-i-gang/konfigurer-survey#next-js) importerer dere komponenten fra `@navikt/lumi-survey/client`.

## Når surveyen vises {#ingen-lagring}

Surveyen vises når komponenten lastes i nettleseren. Skal brukeren svare etter en beregning, legger dere komponenten sammen med resultatet.

Brukeren kan ikke lukke surveyen. Etter innsending blir kvitteringen stående. Surveyen lagrer ingenting i nettleseren og vises på nytt ved neste sidelast. Hvis appen skal huske at brukeren har svart, se [Lagring og samtykke](/guider/lagring#consent).

## Overskriftsnivå {#overskriftsniva}

Surveyens overskrift er en `<h2>` som standard. Står den under en `<h2>` på siden, setter dere `headingLevel="3"`. Dere kan velge nivå to til fem.

## Bredde og utseende

Surveyen følger bredden på elementet rundt den. Tekst og svarfelt er opptil 32rem brede. I en flex-rad bør dere tillate linjebryting med `flex-wrap: wrap` hvis surveyen får mindre enn 16rem ved siden av innholdet. Bruk `style` for å velge farger eller legge til en CSS-klasse. [Stilvalg for `LumiSurveyInline`](/referanse/props-referanse#inline-style).

## Skjemaer i appen {#skjema}

Dere kan plassere surveyen inne i et skjema. Verken **Send** eller Enter i et svarfelt sender inn skjemaet rundt surveyen. Surveyfeltene holdes utenfor skjemaets `FormData` og beholder svarene når appen kaller `form.reset()`.

## Flere surveyer på samme side

Hver survey har egne svar og egen kvittering. Svar med samme `surveyId` vises samlet i dashboardet.

Hvis brukeren bytter til annet innhold mens komponenten fortsatt vises, kan dere starte surveyen på nytt med en ny React-`key`. En ny `surveyId` starter også surveyen på nytt.

Har siden flere apper med hver sin kopi av React, setter dere et eget `identifierPrefix` per app i `createRoot` eller `hydrateRoot`. Da knyttes hjelpetekstene til riktig felt. Ved serverrendring bruker dere samme prefiks på serveren og i nettleseren.

## Visning og svartid

`onViewDock` kalles én gang når minst halvparten av både høyden og bredden på surveyen er synlig. Er surveyen større enn vinduet eller rullefeltet, måles halvparten av den tilgjengelige plassen i den retningen. Hvis brukeren svarer, klikker eller flytter fokus inn i surveyen tidligere, teller det som en visning.

`startedAt` er tidspunktet for visningen. `timeToCompleteMs` måler tiden fram til innsending, også når brukeren gjør noe annet på siden underveis. Feltet følger med når tiden er over ett sekund og under 30 minutter. [Hendelser i widgeten](/referanse/events).
