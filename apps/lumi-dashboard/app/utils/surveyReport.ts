import type { SurveyDocumentV1 } from "@navikt/lumi-survey";

const reportNames = {
  custom: "Custom",
  rating: "Vurdering",
  discovery: "Discovery",
  topTasks: "Top Tasks",
  taskPriority: "Task Priority",
} satisfies Record<NonNullable<SurveyDocumentV1["type"]>, string>;

export function surveyReportName(type: SurveyDocumentV1["type"]): string {
  return reportNames[type ?? "custom"];
}
