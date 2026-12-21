import { ArrowsCirclepathIcon } from "@navikt/aksel-icons";
import {
  Alert,
  BodyShort,
  Box,
  Button,
  CopyButton,
  Detail,
  Heading,
  HGrid,
  HStack,
  Tag,
  VStack,
} from "@navikt/ds-react";
import { type ReactNode, useEffect, useRef } from "react";
import type {
  BigQueryExportDestination,
  BigQueryExportStatus,
} from "~/types/bigQueryExport";
import { ExternalLinkButton } from "./ExternalLink";
import { ActionError } from "./Feedback";
import {
  bigQueryConsoleUrl,
  formatTimestamp,
  nextRunText,
  queuedText,
  rowSummary,
} from "./format";
import { ProblemList } from "./ProblemList";
import { countLabel, SurveySummary } from "./SurveyScope";
import { useFocusAfterLoading } from "./useFocusAfterLoading";

type RunView = {
  label: string;
  tag: ReactNode;
};

function runView(
  destination: BigQueryExportDestination,
  now: number = Date.now(),
): RunView {
  if (destination.runState === "RUNNING")
    return {
      label: "Lumi oppdaterer tabellene nå",
      tag: (
        <Tag data-color="info" variant="moderate">
          Oppdaterer
        </Tag>
      ),
    };
  if (destination.runState === "QUEUED")
    return {
      label:
        queuedText(destination.nextScheduledRunAt, now) ??
        "Kjøringen starter om litt",
      tag: (
        <Tag data-color="neutral" variant="outline">
          I kø
        </Tag>
      ),
    };
  if (destination.lastRun?.status === "FAILED")
    return {
      label: "Siste kjøring feilet",
      tag: (
        <Tag data-color="danger" variant="moderate">
          Feilet
        </Tag>
      ),
    };
  if (destination.lastSuccessAt)
    return {
      label:
        destination.lastSuccessRows?.innsendinger === 0
          ? "Eksporten er ferdig uten innsendinger"
          : "Tabellene er oppdatert",
      tag: (
        <Tag data-color="success" variant="moderate">
          Aktiv
        </Tag>
      ),
    };
  return {
    label: "Venter på første kjøring",
    tag: (
      <Tag data-color="neutral" variant="outline">
        Ikke kjørt ennå
      </Tag>
    ),
  };
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <VStack gap="space-4">
      <Detail weight="semibold">{label}</Detail>
      <BodyShort as="div">{children}</BodyShort>
    </VStack>
  );
}

export function StatusPanel({
  team,
  status,
  destination,
  hasUnavailableText,
  onRun,
  runPending,
  runError,
  focusHeading = false,
}: {
  team: string;
  status: BigQueryExportStatus;
  destination: BigQueryExportDestination;
  hasUnavailableText: boolean;
  onRun: () => void;
  runPending: boolean;
  runError: string | null;
  /** Move focus to the heading when the panel appears, after setup. */
  focusHeading?: boolean;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Only when the panel appears: it replaces the setup form the user left.
  const focusOnMount = useRef(focusHeading);
  useEffect(() => {
    if (focusOnMount.current) headingRef.current?.focus();
  }, []);

  const view = runView(destination);
  const busy =
    destination.runState === "RUNNING" || destination.runState === "QUEUED";
  // «Oppdater tabellene nå» is disabled once the run is queued. Focus then
  // moves to the status the user asked for, so it is not lost.
  const runRequested = useRef(false);
  const runButton = useFocusAfterLoading(runPending);
  useEffect(() => {
    if (!busy || !runRequested.current) return;
    runRequested.current = false;
    headingRef.current?.focus();
  }, [busy]);
  const freeTextSurveys = status.freeTextAvailable
    ? destination.freeTextSurveys
    : [];
  const showTextCount =
    freeTextSurveys.length > 0 ||
    (status.freeTextAvailable && status.freeTextEligibleSurveys.length > 0);
  const datasetName = `${destination.projectId}.${destination.datasetId}`;
  const failedCode =
    destination.lastRun?.status === "FAILED"
      ? destination.lastRun.errorCode
      : null;

  return (
    <Box
      background="raised"
      borderWidth="1"
      borderColor="neutral-subtle"
      borderRadius="12"
      padding={{ xs: "space-16", md: "space-24" }}
    >
      <VStack gap="space-20">
        <HStack justify="space-between" align="center" wrap gap="space-12">
          <div role="status" aria-live="polite">
            <Heading level="2" size="medium" ref={headingRef} tabIndex={-1}>
              {view.label}
            </Heading>
          </div>
          {view.tag}
        </HStack>

        {failedCode && (
          <ProblemList
            problems={[{ code: failedCode }]}
            target={{
              projectId: destination.projectId,
              datasetId: destination.datasetId,
              team,
              serviceAccount: status.serviceAccount,
              location: status.location,
            }}
            heading="Dette stoppet siste kjøring"
            mode="run"
          />
        )}
        <HGrid columns={{ xs: 1, md: 2 }} gap="space-16">
          <Fact label="Surveyer i eksporten">
            <SurveySummary
              team={team}
              selected={destination.selectedSurveys ?? null}
              freeTextSurveys={freeTextSurveys}
            />
          </Fact>
          <Fact label="Innhold">
            Siste 12 måneder
            {showTextCount &&
              (freeTextSurveys.length > 0
                ? ` · Fritekst fra ${countLabel(freeTextSurveys.length)}`
                : " · Ingen fritekst valgt")}
          </Fact>
          <Fact label="Datasett">
            <HStack gap="space-4" align="center" wrap>
              <code style={{ overflowWrap: "anywhere" }}>{datasetName}</code>
              <CopyButton
                copyText={datasetName}
                size="xsmall"
                title="Kopier datasettnavnet"
                activeText="Kopiert"
              />
            </HStack>
          </Fact>
          <Fact label="Rader ved siste vellykkede kjøring">
            {destination.lastSuccessRows
              ? rowSummary(destination.lastSuccessRows)
              : "Ingen radtall ennå"}
          </Fact>
          <Fact
            label={failedCode ? "Siste vellykkede kjøring" : "Sist oppdatert"}
          >
            {formatTimestamp(destination.lastSuccessAt) ?? "Ikke ennå"}
          </Fact>
          <Fact label="Neste kjøring">
            {nextRunText(destination.nextScheduledRunAt) ?? "Ukjent"}
          </Fact>
        </HGrid>

        <div>
          <HStack gap="space-8" wrap>
            <Button
              ref={runButton.ref}
              type="button"
              size="small"
              variant="secondary"
              icon={<ArrowsCirclepathIcon aria-hidden />}
              onClick={() => {
                runRequested.current = true;
                runButton.remember();
                onRun();
              }}
              loading={runPending}
              disabled={busy}
            >
              Oppdater tabellene nå
            </Button>
            <ExternalLinkButton
              href={bigQueryConsoleUrl(
                destination.projectId,
                destination.datasetId,
              )}
              variant="tertiary"
            >
              Åpne datasettet i BigQuery
            </ExternalLinkButton>
          </HStack>
          <ActionError>{runError}</ActionError>
        </div>
        {freeTextSurveys.length > 0 && (
          <Alert variant="info" size="small">
            Alle med tilgang til svarverdier kan lese friteksten. Del bare et
            avgrenset view uten fritekst utenfor teamet.
          </Alert>
        )}
        {hasUnavailableText && (
          <Alert variant="warning" size="small">
            {status.freeTextAvailable
              ? "Noen fritekstvalg gjelder surveyer som ikke lenger har tekstfelt. Åpne «Velg surveyer» for å fjerne valgene."
              : "Lumi har stengt fritekst for teamet. Teksten fjernes fra svarverdier ved neste vellykkede oppdatering. Åpne «Velg surveyer» for å fjerne tidligere valg."}
          </Alert>
        )}
      </VStack>
    </Box>
  );
}
