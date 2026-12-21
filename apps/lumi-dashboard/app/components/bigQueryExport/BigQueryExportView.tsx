import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  ShieldLockIcon,
} from "@navikt/aksel-icons";
import {
  Alert,
  BodyLong,
  BodyShort,
  Box,
  Button,
  Heading,
  HGrid,
  HStack,
  List,
  Loader,
  ReadMore,
  VStack,
} from "@navikt/ds-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  getBigQueryExport,
  runBigQueryExport,
} from "~/server/actions/bigQueryExport";
import {
  type BigQueryExportStatus,
  type BigQueryExportStop,
  DEFAULT_DATASET_ID,
  surveyKey,
} from "~/types/bigQueryExport";
import { writeErrorText } from "~/utils/publicDemo";
import styles from "./BigQueryExportView.module.css";
import { DestinationForm } from "./DestinationForm";
import { ExternalLink } from "./ExternalLink";
import { BIGQUERY_GUIDE_URL, LUMI_SLACK_URL, RATE_LIMIT_TEXT } from "./format";
import { QuestionQueries } from "./QuestionQueries";
import { bigQueryExportQueryKey } from "./queryKey";
import { StatusPanel } from "./StatusPanel";
import { StopExportDialog } from "./StopExportDialog";
import { useFocusAfterLoading } from "./useFocusAfterLoading";

const POLL_WHILE_BUSY_MS = 3_000;
const POLL_WHILE_WAITING_MS = 15_000;
const STOPPING_HEADING = "Lumi stopper eksporten";
const STOPPED_LATER_TEXT = "Eksporten er stoppet.";

/**
 * Polls while a run or a stop is busy. A queued run that waits for the
 * previous run's cooldown is polled less often until it is about to start.
 */
function pollInterval(
  status: BigQueryExportStatus | undefined,
  now: number = Date.now(),
): number | false {
  // Nothing runs or finishes a stop while the export is off.
  if (status?.availability === "DISABLED") return false;
  const destination = status?.destination;
  if (destination?.stopping || destination?.runState === "RUNNING")
    return POLL_WHILE_BUSY_MS;
  if (destination?.runState !== "QUEUED") return false;
  const startsAt = Date.parse(destination.nextScheduledRunAt ?? "");
  return startsAt - now > 60_000 ? POLL_WHILE_WAITING_MS : POLL_WHILE_BUSY_MS;
}

/**
 * Where a stop is. A stop Lumi finishes later, for example after a run, is
 * stopping until the export is gone. The page can then say that it is done,
 * also when it was opened while the stop was going on.
 */
type StopState =
  | { phase: "none" }
  | { phase: "stopping"; byUser: boolean }
  | { phase: "stopped"; tablesRemoved: boolean };

const NO_STOP: StopState = { phase: "none" };

/** Focus is lost when the element that had it is gone. */
function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body;
}

export function BigQueryExportView({ team }: { team: string }) {
  const [stop, setStop] = useState<StopState>(NO_STOP);
  // Read out when a notice appears while focus is somewhere else.
  const [announcement, setAnnouncement] = useState("");
  const [started, setStarted] = useState(false);
  // False while the page shows the status for the first time. A notice that
  // appears later replaces something the user saw.
  const [shown, setShown] = useState(false);
  // Only a retry the user starts shows a spinner, not the background polling.
  const [retrying, setRetrying] = useState(false);
  const query = useQuery({
    queryKey: bigQueryExportQueryKey(team),
    queryFn: () => getBigQueryExport({ data: { team } }),
    refetchInterval: (current) => pollInterval(current.state.data),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const loadRetryButton = useFocusAfterLoading(query.isFetching);
  const refreshRetryButton = useFocusAfterLoading(retrying);
  const destinationState = !query.data?.destination
    ? "none"
    : query.data.destination.stopping
      ? "stopping"
      : "active";
  useEffect(() => {
    if (query.data) setShown(true);
  }, [query.data]);
  // The status shows a stop also when it was not made on this page, and a new
  // export that someone has set up ends what the page said about the old one.
  useEffect(() => {
    if (destinationState === "stopping")
      setStop((current) =>
        current.phase === "stopping"
          ? current
          : { phase: "stopping", byUser: false },
      );
    else if (destinationState === "active") setStop(NO_STOP);
  }, [destinationState]);
  if (query.isPending)
    return (
      <HStack gap="space-12" align="center">
        <Loader size="medium" title="Henter BigQuery-eksporten" />
        <BodyShort>Henter BigQuery-eksporten …</BodyShort>
      </HStack>
    );
  if (!query.data)
    return (
      <Alert variant="error" role="alert">
        <VStack gap="space-8" align="start">
          Lumi fikk ikke hentet BigQuery-eksporten for teamet.
          <Button
            ref={loadRetryButton.ref}
            type="button"
            size="small"
            variant="tertiary"
            onClick={() => {
              loadRetryButton.remember();
              void query.refetch();
            }}
            loading={query.isFetching}
          >
            Prøv igjen
          </Button>
        </VStack>
      </Alert>
    );

  const status = query.data;
  const stoppedNotice =
    !status.destination &&
    (stop.phase === "stopped" ? (
      <StoppedNotice
        tablesRemoved={stop.tablesRemoved}
        announce={setAnnouncement}
      />
    ) : stop.phase === "stopping" ? (
      <StoppedNotice tablesRemoved={null} announce={setAnnouncement} />
    ) : null);
  const onStopped = (result: BigQueryExportStop) =>
    setStop(
      result.stopping
        ? { phase: "stopping", byUser: true }
        : { phase: "stopped", tablesRemoved: result.tablesRemoved },
    );
  const stopping = status.destination?.stopping ? (
    <StoppingNotice
      datasetName={`${status.destination.projectId}.${status.destination.datasetId}`}
      focus={stop.phase === "stopping" && stop.byUser}
      afterLoad={shown}
      announce={setAnnouncement}
    />
  ) : null;
  const retry = async () => {
    setRetrying(true);
    try {
      await query.refetch();
    } finally {
      setRetrying(false);
    }
  };

  let content: ReactNode;
  if (status.availability === "DISABLED")
    content = (
      <Alert variant="info">
        BigQuery-eksport er ikke slått på i dette miljøet.
      </Alert>
    );
  else if (status.availability === "PILOT_ONLY")
    content = (
      <VStack gap="space-16">
        {stoppedNotice}
        <Alert variant="info">
          <Heading level="2" size="small" spacing>
            BigQuery-eksport er i pilot
          </Heading>
          Team eSyfo og iSyfo tester eksporten først. Skriv i{" "}
          <ExternalLink href={LUMI_SLACK_URL}>#lumi på Slack</ExternalLink> hvis
          teamet vil være med.
        </Alert>
        {stopping ??
          (status.destination && (
            <StopOnly status={status} team={team} onStopped={onStopped} />
          ))}
      </VStack>
    );
  else if (!status.destination)
    content = (
      <VStack gap="space-20">
        {stoppedNotice}
        <HGrid
          columns={{ xs: 1, lg: "minmax(0, 2fr) minmax(0, 1fr)" }}
          gap="space-24"
          align="start"
        >
          <Box
            background="raised"
            borderWidth="1"
            borderColor="neutral-subtle"
            borderRadius="12"
            padding={{ xs: "space-16", md: "space-24" }}
          >
            <DestinationForm
              key={`setup:${team}`}
              team={team}
              status={status}
              mode="setup"
              initial={{
                projectId: status.suggestedProjectId ?? "",
                datasetId: DEFAULT_DATASET_ID,
                freeTextSurveys: [],
                selectedSurveys: null,
              }}
              onStarted={() => {
                setStop(NO_STOP);
                setAnnouncement("");
                setStarted(true);
              }}
            />
          </Box>
          <Introduction />
        </HGrid>
      </VStack>
    );
  else if (stopping) content = stopping;
  else
    content = (
      <ActiveExport
        key={`active:${team}`}
        team={team}
        status={status}
        destination={status.destination}
        focusStatus={started}
        onStopped={(result) => {
          setStarted(false);
          onStopped(result);
        }}
      />
    );

  return (
    <div>
      <span role="status" className={styles.srOnly}>
        {announcement}
      </span>
      {/* A failed background update keeps the page and says so. */}
      <div aria-live="polite">
        {query.isError && (
          <Box paddingBlock="space-0 space-16">
            <Alert variant="warning" size="small">
              <HStack gap="space-8" align="center" wrap>
                Lumi fikk ikke oppdatert statusen.
                <Button
                  ref={refreshRetryButton.ref}
                  type="button"
                  size="xsmall"
                  variant="tertiary"
                  onClick={() => {
                    refreshRetryButton.remember();
                    void retry();
                  }}
                  loading={retrying}
                >
                  Prøv igjen
                </Button>
              </HStack>
            </Alert>
          </Box>
        )}
      </div>
      {content}
    </div>
  );
}

/**
 * Says how a stop ended. Null tablesRemoved: Lumi finished the stop later,
 * and the page did not get the result.
 */
function StoppedNotice({
  tablesRemoved,
  announce,
}: {
  tablesRemoved: boolean | null;
  announce: (text: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const atMount = useRef({ tablesRemoved, announce });
  // After the stop dialog, the dialog and the button that opened it are
  // gone, so focus moves to the notice. A stop Lumi finished later takes
  // focus only if it went with the notice about the stop, and is read out
  // when focus is somewhere else.
  useEffect(() => {
    const { tablesRemoved, announce } = atMount.current;
    if (tablesRemoved !== null || focusIsLost()) ref.current?.focus();
    else announce(STOPPED_LATER_TEXT);
  }, []);
  return (
    <Alert
      ref={ref}
      tabIndex={-1}
      variant={tablesRemoved === false ? "warning" : "success"}
      size="small"
    >
      {tablesRemoved === null
        ? STOPPED_LATER_TEXT
        : tablesRemoved
          ? "Eksporten er stoppet, og Lumis tabeller er slettet."
          : "Eksporten er stoppet. Lumi fikk ikke slettet alle tabellene, men de forsvinner av seg selv innen sju dager."}
    </Alert>
  );
}

/** Shown until Lumi has finished a stop, for example after a run. */
function StoppingNotice({
  datasetName,
  focus,
  afterLoad,
  announce,
}: {
  datasetName: string;
  /** The user has just stopped the export on this page. */
  focus: boolean;
  /** The notice replaced what the page showed, for example after a poll. */
  afterLoad: boolean;
  announce: (text: string) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const atMount = useRef({ afterLoad, announce });
  // When the stop dialog closes, or the notice replaces the export the user
  // was working with, the heading takes focus so it is not lost. The status
  // can show the stop before the dialog has the answer, so the answer moves
  // focus too. Focus somewhere else stays, and the notice is read out.
  useEffect(() => {
    const { afterLoad, announce } = atMount.current;
    if (focus || (afterLoad && focusIsLost())) headingRef.current?.focus();
    else if (afterLoad) announce(`${STOPPING_HEADING}.`);
  }, [focus]);
  return (
    <Alert variant="info">
      <Heading ref={headingRef} tabIndex={-1} level="2" size="small" spacing>
        {STOPPING_HEADING}
      </Heading>
      <BodyLong>
        Lumi starter ingen nye kjøringer og sletter tabellene i{" "}
        <code style={{ overflowWrap: "anywhere" }}>{datasetName}</code> så snart
        det går. Det tar som regel noen minutter. Du kan lukke siden.
      </BodyLong>
    </Alert>
  );
}

function Introduction() {
  return (
    <VStack gap="space-24">
      <VStack gap="space-8">
        <HStack gap="space-8" align="center">
          <ClockIcon aria-hidden fontSize="1.5rem" />
          <Heading level="2" size="small">
            Slik oppdateres kopien
          </Heading>
        </HStack>
        <BodyLong size="small">
          Hver natt etter kl. 01 henter Lumi svar fra de siste tolv månedene.
          Sletter du et svar i Lumi, forsvinner det fra BigQuery ved neste
          vellykkede kjøring.
        </BodyLong>
        <BodyLong size="small">
          Tabellene utløper sju dager etter siste oppdatering.
        </BodyLong>
      </VStack>
      <VStack gap="space-8">
        <HStack gap="space-8" align="center">
          <ShieldLockIcon aria-hidden fontSize="1.5rem" />
          <Heading level="2" size="small">
            Teamets ansvar
          </Heading>
        </HStack>
        <BodyLong size="small">
          Teamet har ansvaret for kopien på vegne av Nav og godkjenner hvem som
          får tilgang. Dere kan sjekke egne tall uten å dele data.
        </BodyLong>
        <ExternalLink href={`${BIGQUERY_GUIDE_URL}#ansvar`}>
          Les guiden før du starter
        </ExternalLink>
      </VStack>
    </VStack>
  );
}

function ActiveExport({
  team,
  status,
  destination,
  focusStatus,
  onStopped,
}: {
  team: string;
  status: BigQueryExportStatus;
  destination: NonNullable<BigQueryExportStatus["destination"]>;
  focusStatus: boolean;
  onStopped: (result: BigQueryExportStop) => void;
}) {
  const queryClient = useQueryClient();
  const [stopOpen, setStopOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsId = useId();
  const settingsDescriptionId = useId();
  // Keep stale opt-ins in the form so the team can remove them, but never
  // include their text in SQL examples.
  const eligible = new Set(
    status.freeTextAvailable
      ? status.freeTextEligibleSurveys.map(surveyKey)
      : [],
  );
  const selected =
    destination.selectedSurveys &&
    new Set(destination.selectedSurveys.map(surveyKey));
  const freeTextSurveys = destination.freeTextSurveys.filter(
    (survey) =>
      eligible.has(surveyKey(survey)) &&
      (!selected || selected.has(surveyKey(survey))),
  );
  const run = useMutation({
    mutationFn: () => runBigQueryExport({ data: { team } }),
    retry: false,
    onSuccess: (result) => {
      if (result.ok)
        queryClient.setQueryData(bigQueryExportQueryKey(team), result.value);
      // Someone may have stopped the export. The page then shows the stop.
      else if (
        result.reason === "unavailable" ||
        result.reason === "not-configured"
      )
        void queryClient.invalidateQueries({
          queryKey: bigQueryExportQueryKey(team),
        });
    },
  });
  const runError = run.isError
    ? writeErrorText(
        run.error,
        "Lumi fikk ikke startet en ny kjøring. Prøv igjen.",
      )
    : run.data && !run.data.ok
      ? run.data.reason === "limit"
        ? RATE_LIMIT_TEXT
        : "Lumi kan ikke starte en ny kjøring nå."
      : null;

  return (
    <VStack gap="space-20">
      <StatusPanel
        team={team}
        status={status}
        destination={destination}
        hasUnavailableText={
          freeTextSurveys.length < destination.freeTextSurveys.length
        }
        onRun={() => {
          if (!run.isPending) run.mutate();
        }}
        runPending={run.isPending}
        runError={runError}
        focusHeading={focusStatus}
      />
      <Box
        as="section"
        aria-label="Innstillinger for BigQuery-eksporten"
        background="raised"
        borderWidth="1"
        borderColor="neutral-subtle"
        borderRadius="12"
        padding={{ xs: "space-16", md: "space-24" }}
      >
        <HStack justify="space-between" align="center" wrap gap="space-12">
          <VStack gap="space-4">
            <Heading level="2" size="small">
              Innstillinger
            </Heading>
            <BodyShort size="small" id={settingsDescriptionId}>
              {eligible.size > 0
                ? "Velg surveyer og fritekst per survey, eller bytt datasett."
                : "Start og stopp eksport per survey eller bytt datasett."}
            </BodyShort>
          </VStack>
          <Button
            type="button"
            size="small"
            variant={settingsOpen ? "secondary" : "primary"}
            icon={
              settingsOpen ? (
                <ChevronUpIcon aria-hidden />
              ) : (
                <ChevronDownIcon aria-hidden />
              )
            }
            iconPosition="right"
            aria-expanded={settingsOpen}
            aria-controls={settingsId}
            aria-describedby={settingsDescriptionId}
            onClick={() => setSettingsOpen((open) => !open)}
          >
            {settingsOpen ? "Lukk innstillinger" : "Velg surveyer"}
          </Button>
        </HStack>
        <Box
          id={settingsId}
          hidden={!settingsOpen}
          paddingBlock="space-20 space-0"
        >
          <DestinationForm
            team={team}
            status={status}
            mode="edit"
            initial={{
              projectId: destination.projectId,
              datasetId: destination.datasetId,
              freeTextSurveys: destination.freeTextSurveys,
              selectedSurveys: destination.selectedSurveys ?? null,
            }}
          />
        </Box>
      </Box>
      {destination.lastSuccessAt &&
        destination.runState === "IDLE" &&
        destination.lastRun?.status !== "FAILED" &&
        (destination.lastSuccessRows?.svar === 0 ? (
          <BodyShort>
            Eksporten lyktes. Det var ingen svarverdier i utvalget de siste 12
            månedene.
          </BodyShort>
        ) : (
          <QuestionQueries
            key={`${destination.projectId}.${destination.datasetId}`}
            team={team}
            destination={{ ...destination, freeTextSurveys }}
          />
        ))}
      <Tables />
      <div>
        <Button
          type="button"
          variant="secondary"
          data-color="danger"
          size="small"
          onClick={() => setStopOpen(true)}
        >
          Stopp eksporten
        </Button>
      </div>
      <StopExportDialog
        team={team}
        datasetName={`${destination.projectId}.${destination.datasetId}`}
        open={stopOpen}
        onClose={() => setStopOpen(false)}
        onStopped={(result) => {
          setStopOpen(false);
          onStopped(result);
        }}
      />
    </VStack>
  );
}

function Tables() {
  return (
    <ReadMore header="Hva inneholder tabellene?">
      <VStack gap="space-8">
        <BodyShort size="small">
          Hver natt etter kl. 01 erstatter Lumi tabellene med svar fra de siste
          tolv månedene. Svar du sletter i dashboardet, forsvinner fra BigQuery
          ved neste vellykkede oppdatering.
        </BodyShort>
        <List as="ul" size="small">
          <List.Item title="innsendinger">
            Én rad per innsendt survey. Bruk tabellen for å telle innsendinger.
          </List.Item>
          <List.Item title="svarverdier">
            Én rad per svarverdi. Flervalg gir én rad per valgt alternativ.
            Sorter en innsending på <code>svar_nr</code> og <code>valg_nr</code>{" "}
            for å se svarene i innsendt rekkefølge. En rad med typen TEXT viser
            at feltet er besvart. Kolonnen fritekst er NULL med mindre dere har
            valgt fritekst for surveyen.
          </List.Item>
        </List>
        <ExternalLink href={`${BIGQUERY_GUIDE_URL}#kolonner`}>
          Se alle kolonnene
        </ExternalLink>
      </VStack>
    </ReadMore>
  );
}

function StopOnly({
  team,
  status,
  onStopped,
}: {
  team: string;
  status: BigQueryExportStatus;
  onStopped: (result: BigQueryExportStop) => void;
}) {
  const [open, setOpen] = useState(false);
  const destination = status.destination;
  if (!destination) return null;
  const datasetName = `${destination.projectId}.${destination.datasetId}`;
  return (
    <VStack gap="space-8" align="start">
      <BodyShort>
        Teamet har fortsatt en eksport til{" "}
        <code style={{ overflowWrap: "anywhere" }}>{datasetName}</code>, men
        Lumi oppdaterer den ikke lenger.
      </BodyShort>
      <Button
        type="button"
        variant="secondary"
        data-color="danger"
        size="small"
        onClick={() => setOpen(true)}
      >
        Stopp eksporten
      </Button>
      <StopExportDialog
        team={team}
        datasetName={datasetName}
        open={open}
        onClose={() => setOpen(false)}
        onStopped={(result) => {
          setOpen(false);
          onStopped(result);
        }}
      />
    </VStack>
  );
}
