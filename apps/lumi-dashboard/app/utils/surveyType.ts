import type { SurveyDocumentV1 } from "@navikt/lumi-survey";

export type SurveyTypeId = NonNullable<SurveyDocumentV1["type"]>;

/** The order the types are offered in when a team starts a draft. */
export const SURVEY_TYPE_IDS = [
  "rating",
  "discovery",
  "topTasks",
  "taskPriority",
  "custom",
] as const satisfies readonly SurveyTypeId[];

interface SurveyTypeText {
  /** The name Surveyverksted, the dashboard and the documentation share. */
  name: string;
  /** What a team that picks the type wants to find out. */
  question: string;
  /** What the person who answers is asked, or that the type asks nothing itself. */
  asks: string;
  /** What the dashboard does with the answers. */
  shows: string;
}

/*
 * One description of each survey type. The texts name no reader, so the same
 * sentence fits where the team chooses a type and where one author edits it.
 */
export const surveyTypes: Record<SurveyTypeId, SurveyTypeText> = {
  rating: {
    name: "Vurdering",
    question: "Hva synes brukerne om tjenesten?",
    asks: "Brukeren gir en vurdering og kan skrive en kommentar.",
    shows:
      "Dashboardet viser hvordan vurderingene fordeler seg og utvikler seg over tid.",
  },
  discovery: {
    name: "Discovery",
    question: "Hva kommer brukerne for å gjøre?",
    asks: "Brukeren skriver oppgaven med egne ord og svarer på om hen fikk gjort den.",
    shows:
      "Dashboardet viser oppgavene som går igjen, og hvor mange som fikk gjort dem.",
  },
  topTasks: {
    name: "Top Tasks",
    question: "Får brukerne gjort de vanligste oppgavene?",
    asks: "Brukeren velger oppgaven fra teamets liste og svarer på om hen fikk gjort den.",
    shows: "Dashboardet viser hvor mange som fikk gjort hver oppgave.",
  },
  taskPriority: {
    name: "Task Priority",
    question: "Hvilke oppgaver er viktigst for brukerne?",
    asks: "Brukeren velger de viktigste oppgavene fra teamets liste.",
    shows: "Dashboardet rangerer oppgavene etter antall stemmer.",
  },
  custom: {
    name: "Custom",
    question: "Noe annet",
    asks: "Ingen spørsmål er gitt på forhånd. Teamet setter sammen surveyen selv.",
    shows: "Dashboardet viser svarene på hvert spørsmål.",
  },
};

export function surveyTypeId(type: SurveyDocumentV1["type"]): SurveyTypeId {
  return type ?? "custom";
}

export function surveyTypeName(type: SurveyDocumentV1["type"]): string {
  return surveyTypes[surveyTypeId(type)].name;
}
