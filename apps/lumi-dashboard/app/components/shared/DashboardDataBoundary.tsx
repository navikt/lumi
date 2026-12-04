import { Loader } from "@navikt/ds-react";
import { type ReactNode, useEffect, useMemo } from "react";
import { Header } from "~/components/shared/Header";
import { useFilterBootstrap } from "~/hooks/useFilterBootstrap";
import { useSearchParams } from "~/hooks/useSearchParams";
import { surveyFilterChanges } from "~/utils/dashboardSurveyFilters";

/** Mount the data queries once the URL describes the visible selection. */
export function DashboardDataBoundary({ children }: { children: ReactNode }) {
  const { params, setParams } = useSearchParams();
  const { data, isPending, isStale, isFetching, isFetchedAfterMount } =
    useFilterBootstrap();
  // An old cached selection may have been archived while the page was closed.
  // Once mounted, ordinary polling keeps the current view on screen.
  const waitingForSelection =
    Boolean(params.app || params.surveyId) &&
    (isPending || (isStale && isFetching && !isFetchedAfterMount));
  const correction = useMemo(() => {
    if (!data || waitingForSelection) return;
    const survey = surveyFilterChanges(params, data);
    // A default team lookup that timed out in beforeLoad can finish here.
    if (!params.team && data.selectedTeam)
      return { ...survey, team: data.selectedTeam };
    return survey;
  }, [params, data, waitingForSelection]);
  useEffect(() => {
    if (correction) void setParams(correction, { keepHash: true });
  }, [correction, setParams]);

  // For a link without an app or survey, the route already chose the period.
  // If bootstrap fails, the same route defaults bound the automatic period.
  return (
    <>
      <Header />
      {waitingForSelection || correction ? (
        <main className="main-container">
          <Loader title="Henter filtre" />
        </main>
      ) : (
        children
      )}
    </>
  );
}
