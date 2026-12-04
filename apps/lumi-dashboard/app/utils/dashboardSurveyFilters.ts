import type { SearchParams } from "~/schemas/searchSchema";
import type { FilterBootstrapResponse } from "~/types/schemas";
import {
  getSurveyPeriodMetadata,
  resolveDashboardPeriod,
} from "~/utils/dashboardPeriod";
import { getVisibleApps, isSurveyArchived } from "~/utils/surveyArchiveUtils";

/** Changes to a shared link or to filters whose survey has since been archived. */
export function surveyFilterChanges(
  params: Partial<SearchParams>,
  bootstrap: FilterBootstrapResponse,
): Partial<SearchParams> | undefined {
  const { surveyId, app } = params;
  const showArchived = params.showArchived === "true";
  const hiddenApp =
    app && !showArchived && !getVisibleApps(bootstrap, false).includes(app);
  const hiddenSurvey =
    surveyId &&
    !showArchived &&
    isSurveyArchived(surveyId, bootstrap.surveyMeta);
  if (hiddenApp || hiddenSurvey) {
    const period = resolveDashboardPeriod(params);
    return {
      ...(hiddenApp && { app: undefined }),
      surveyId: undefined,
      task: undefined,
      choice: undefined,
      rating: undefined,
      phrase: undefined,
      ...(period.dateMode === "auto" && {
        dateMode: period.dateMode,
        fromDate: period.fromDate,
        toDate: period.toDate,
      }),
      page: "1",
    };
  }
  if (!surveyId) return;

  const period = resolveDashboardPeriod({
    ...params,
    surveyMeta: getSurveyPeriodMetadata(bootstrap, surveyId, app),
  });
  if (
    period.dateMode === "auto" &&
    (params.dateMode !== period.dateMode ||
      params.fromDate !== period.fromDate ||
      params.toDate !== period.toDate)
  ) {
    return {
      dateMode: period.dateMode,
      fromDate: period.fromDate,
      toDate: period.toDate,
      page: "1",
    };
  }
}
