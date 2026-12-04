import { Loader } from "@navikt/ds-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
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

  // The loader stands in for the page until the page has been shown for this
  // address. When polling or a retry changes the filters after that, the
  // correction is written while the page stays mounted. An open dialog, the
  // expanded rows and a running export are kept.
  const address = JSON.stringify(params);
  const settled = !waitingForSelection && !correction;
  const [shownAddress, setShownAddress] = useState<string>();
  if (settled && shownAddress !== address) setShownAddress(address);

  // For a link without an app or survey, the route already chose the period.
  // If bootstrap fails, the same route defaults bound the automatic period.
  return (
    <>
      <Header />
      {!settled && shownAddress !== address ? (
        <main className="main-container">
          <Loader title="Henter filtre" />
        </main>
      ) : (
        children
      )}
    </>
  );
}
