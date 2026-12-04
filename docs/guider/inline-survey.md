---
title: Vis surveyen ved innholdet
---

# Vis surveyen ved innholdet

Bruk `LumiSurveyInline` når spørsmålet gjelder noe bestemt på siden, for eksempel resultatet fra en kalkulator. Komponenten finnes fra versjon 2.6.0 av `@navikt/lumi-survey`.

Velg **Ved innholdet** under **Visning** i Surveyverksted. På versjonssiden finner dere et [kodeeksempel for appen](/kom-i-gang/konfigurer-survey).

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

Surveyen følger bredden på elementet rundt den. Tekst og svarfelt er opptil 32rem brede. I en flex-rad bør dere tillate linjebryting med `flex-wrap: wrap` hvis surveyen får mindre enn 16rem ved siden av innholdet. Bruk `style` for å velge farger og knappevariant eller legge til en CSS-klasse. [Stilvalg for `LumiSurveyInline`](/referanse/props-referanse#inline-style).

## Skill surveyen fra innholdet rundt {#bakgrunn}

Surveyen har hvit bakgrunn og en tynn grå kant. Mellom andre Aksel-komponenter på en hvit side kan den se ut som en del av innholdet rundt. Gi den en annen bakgrunn med `panelBackground` i `style`.

```tsx
<LumiSurveyInline
  surveyId="kalkulator-tilbakemelding"
  survey={survey}
  transport={{ endpoint: "/api/lumi/feedback" }}
  style={{ panelBackground: "neutral-soft" }}
/>
```

På en hvit side passer `"neutral-soft"`, som er lys grå, eller `"accent-soft"`, som er lys blå. På en grå side skiller standarden `"default"` seg ut, fordi den er hvit. Tekstfeltene i surveyen er hvite på disse bakgrunnene.

Kanten kan få samme fargetone som bakgrunnen med `panelBorderColor`, for eksempel `"accent-subtle"` sammen med `"accent-soft"`.

Dere kan bruke alle [bakgrunnsfargene i Aksel](https://aksel.nav.no/grunnleggende/styling/design-tokens#backgroundColor) som komponenten `Box` godtar. Aksel bruker fargene `info`, `success`, `warning` og `danger` til varsler, så velg en bakgrunn i en annen farge.

Forhåndsvisningen i Surveyverksted viser surveyen med standardfargene. Bakgrunnen setter dere i koden.

## Knappene {#knapper}

**Start**, **Neste** og **Send tilbakemelding** er sekundærknapper, og **Tilbake** er en tertiærknapp. Primærknappen er dermed ledig for hovedhandlingen på siden, for eksempel knappen som går videre i et skjema.

Har siden ingen primærknapp, kan surveyen få primærknappen. Sett `buttonVariant` i `style` til `"primary"`. Da blir **Tilbake** en sekundærknapp.

```tsx
<LumiSurveyInline
  surveyId="kalkulator-tilbakemelding"
  survey={survey}
  transport={{ endpoint: "/api/lumi/feedback" }}
  style={{ buttonVariant: "primary" }}
/>
```

Teksten på knappen som sender inn, endrer dere med `submit` i `labels`, for eksempel `submit: "Send svaret"`. [Alle tekstene i `labels`](/referanse/props-referanse#labels-lumisurveylabels).

`buttonVariant` og teksten **Send tilbakemelding** kom i versjon 2.7.0. I versjon 2.6 er knappene primærknapper, og knappen som sender inn, heter **Send**.

På versjonssiden i Surveyverksted kan dere velge **Primær** under **Knapp i surveyen**. Forhåndsvisningen og eksempelet for appen viser da primærknappen, og valget følger med i lenken til versjonen.

## Skjemaer i appen {#skjema}

Dere kan plassere surveyen inne i et skjema. Verken **Send tilbakemelding** eller Enter i et svarfelt sender inn skjemaet rundt surveyen. Surveyfeltene holdes utenfor skjemaets `FormData` og beholder svarene når appen kaller `form.reset()`.

## Flere surveyer på samme side

Hver survey har egne svar og egen kvittering. Svar med samme `surveyId` vises samlet i dashboardet.

Hvis brukeren bytter til annet innhold mens komponenten fortsatt vises, kan dere starte surveyen på nytt med en ny React-`key`. En ny `surveyId` starter også surveyen på nytt.

Har siden flere apper med hver sin kopi av React, setter dere et eget `identifierPrefix` per app i `createRoot` eller `hydrateRoot`. Da knyttes hjelpetekstene til riktig felt. Ved serverrendring bruker dere samme prefiks på serveren og i nettleseren.

## Visning og svartid

`onViewDock` kalles én gang når minst halvparten av både høyden og bredden på surveyen er synlig. Er surveyen større enn vinduet eller rullefeltet, måles halvparten av den tilgjengelige plassen i den retningen. Hvis brukeren svarer, klikker eller flytter fokus inn i surveyen tidligere, teller det som en visning.

`startedAt` er tidspunktet for visningen. `timeToCompleteMs` måler tiden fram til innsending, også når brukeren gjør noe annet på siden underveis. Feltet følger med når tiden er over ett sekund og under 30 minutter. [Hendelser i widgeten](/referanse/events).
