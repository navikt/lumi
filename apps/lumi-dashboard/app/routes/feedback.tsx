import { Box, Heading, VStack } from "@navikt/ds-react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FeedbackTable } from "~/components/feedback/FeedbackTable";
import { ActiveFiltersChips } from "~/components/shared/ActiveFiltersChips";
import { DashboardDataBoundary } from "~/components/shared/DashboardDataBoundary";
import { FilterBar } from "~/components/shared/FilterBar";
import { searchSchema } from "~/schemas/searchSchema";
import { redirectToDashboardPeriod } from "~/utils/dashboardSearchDefaults";

export const Route = createFileRoute("/feedback")({
  validateSearch: searchSchema,
  beforeLoad: ({ location }) => redirectToDashboardPeriod(location),
  component: () => (
    <DashboardDataBoundary>
      <FeedbackPage />
    </DashboardDataBoundary>
  ),
});

function FeedbackPage() {
  const [filterResetVersion, setFilterResetVersion] = useState(0);

  return (
    <Box
      paddingBlock={{ xs: "space-16", md: "space-24" }}
      paddingInline={{ xs: "space-12", sm: "space-16" }}
      className="main-container"
      as="main"
    >
      <VStack gap="space-24">
        <Heading size="large" level="1">
          Tilbakemeldinger
        </Heading>
        <FilterBar showDetails filterResetVersion={filterResetVersion} />
        <ActiveFiltersChips />
        <FeedbackTable
          onResetFilters={() => setFilterResetVersion((version) => version + 1)}
        />
      </VStack>
    </Box>
  );
}
