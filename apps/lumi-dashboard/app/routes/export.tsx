import { Alert, BodyShort, Box, Heading, VStack } from "@navikt/ds-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ExportPanel } from "~/components/export/Panel";
import { DashboardDataBoundary } from "~/components/shared/DashboardDataBoundary";
import { FilterBar } from "~/components/shared/FilterBar";
import { useTeamAccessDenied } from "~/hooks/useTeamAccessDenied";
import { searchSchema } from "~/schemas/searchSchema";
import { redirectToDashboardPeriod } from "~/utils/dashboardSearchDefaults";

export const Route = createFileRoute("/export")({
  validateSearch: searchSchema,
  beforeLoad: ({ location }) => redirectToDashboardPeriod(location),
  component: () => (
    <DashboardDataBoundary>
      <ExportPage />
    </DashboardDataBoundary>
  ),
});

function ExportPage() {
  // FilterBar explains why the team's data cannot be fetched.
  const teamAccessDenied = useTeamAccessDenied();

  return (
    <Box
      paddingBlock={{ xs: "space-16", md: "space-24" }}
      paddingInline={{ xs: "space-12", sm: "space-16" }}
      className="main-container"
      as="main"
    >
      <VStack gap="space-24">
        <Heading size="large" level="1">
          Eksporter data
        </Heading>

        <Box
          background="raised"
          borderWidth="1"
          borderColor="neutral-subtle"
          borderRadius="8"
          padding="space-20"
        >
          <Heading size="small" level="2" spacing>
            BigQuery-eksport
          </Heading>
          <BodyShort spacing>
            Få en kopi av svarene i teamets eget BigQuery-datasett, oppdatert
            hver natt. Derfra kan du dele dataene på Datamarkedsplassen og bruke
            dem i Metabase og datafortellinger.
          </BodyShort>
          <Link to="/bigquery" search={(previous) => ({ team: previous.team })}>
            Gå til BigQuery-eksport
          </Link>
        </Box>

        <FilterBar showDetails />

        <Alert variant="info" size="small">
          Eksporterte data vil automatisk ha sensitiv informasjon fjernet
          (fødselsnummer, e-post, telefonnummer osv.)
        </Alert>

        {teamAccessDenied ? null : <ExportPanel />}
      </VStack>
    </Box>
  );
}
