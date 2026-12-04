export function downloadSurveyJson(
  json: string,
  surveyId: string,
  suffix: string,
) {
  const filename =
    surveyId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "survey";
  const href = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = href;
  link.download = `${filename}-${suffix}.json`;
  link.click();
  URL.revokeObjectURL(href);
}
