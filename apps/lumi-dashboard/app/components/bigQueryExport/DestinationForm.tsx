import {
  BodyLong,
  BodyShort,
  Box,
  Button,
  Checkbox,
  Heading,
  HGrid,
  HStack,
  InlineMessage,
  ReadMore,
  TextField,
  VStack,
} from "@navikt/ds-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  saveBigQueryExport,
  verifyBigQueryExport,
} from "~/server/actions/bigQueryExport";
import {
  BIGQUERY_DATASET_ID_PATTERN,
  type BigQueryExportFailureReason,
  type BigQueryExportResult,
  type BigQueryExportStatus,
  BigQueryExportTargetSchema,
  type BigQueryExportVerification,
  GCP_PROJECT_ID_PATTERN,
} from "~/types/bigQueryExport";
import { writeErrorText } from "~/utils/publicDemo";
import { ExternalLink } from "./ExternalLink";
import { ActionFeedback, LiveRegion } from "./Feedback";
import { LUMI_SLACK_URL, RATE_LIMIT_TEXT } from "./format";
import { ProblemList } from "./ProblemList";
import { bigQueryExportQueryKey } from "./queryKey";
import { SetupSql, type SqlTarget } from "./SetupSql";
import { useFocusAfterLoading } from "./useFocusAfterLoading";

const FAILURE_TEXTS: Record<BigQueryExportFailureReason, string> = {
  unavailable: "BigQuery-eksport er ikke tilgjengelig for teamet nå.",
  "not-configured": "Teamet har ikke satt opp BigQuery-eksport.",
  "invalid-input": "Sjekk at prosjekt og datasett er skrevet riktig.",
  limit: RATE_LIMIT_TEXT,
  problems: "Datasettet må ordnes før Lumi kan bruke det.",
};

export interface DestinationValues {
  projectId: string;
  datasetId: string;
  includeFreeText: boolean;
}

type Mode = "setup" | "edit";

function sameValues(a: DestinationValues, b: DestinationValues): boolean {
  return (
    a.projectId === b.projectId &&
    a.datasetId === b.datasetId &&
    a.includeFreeText === b.includeFreeText
  );
}

function valuesKey(values: DestinationValues): string {
  return `${values.projectId}|${values.datasetId}|${values.includeFreeText}`;
}

// Keep only the destination in this tab. Free text and a successful check
// must never follow a draft across a reload.
function setupDraft(
  team: string,
  initial: DestinationValues,
): DestinationValues {
  try {
    const draft = BigQueryExportTargetSchema.safeParse(
      JSON.parse(sessionStorage.getItem(`bigquery:${team}`) ?? "null"),
    );
    if (
      draft.success &&
      draft.data.team === team &&
      (!initial.projectId || draft.data.projectId === initial.projectId)
    ) {
      return {
        ...initial,
        projectId: draft.data.projectId,
        datasetId: draft.data.datasetId,
      };
    }
  } catch {
    // Storage may be unavailable.
  }
  return initial;
}

function rememberTarget(team: string, values?: DestinationValues) {
  try {
    const key = `bigquery:${team}`;
    if (!values) sessionStorage.removeItem(key);
    else
      sessionStorage.setItem(
        key,
        JSON.stringify({
          team,
          projectId: values.projectId,
          datasetId: values.datasetId,
        }),
      );
  } catch {
    // Setup also works with storage disabled.
  }
}

export function DestinationForm({
  team,
  status,
  initial,
  mode,
  onStarted,
}: {
  team: string;
  status: BigQueryExportStatus;
  /** The saved destination when editing, otherwise the suggested values. */
  initial: DestinationValues;
  mode: Mode;
  /** Called when «Start eksporten» has saved the destination. */
  onStarted?: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    mode === "setup" ? setupDraft(team, initial) : initial,
  );
  // Follow the saved destination when it changes outside this form, as long
  // as the user has not edited the form.
  const [synced, setSynced] = useState(initial);
  if (!sameValues(initial, synced)) {
    setSynced(initial);
    if (sameValues(values, synced)) setValues(initial);
  }
  const [touched, setTouched] = useState({
    projectId: false,
    datasetId: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const projectRef = useRef<HTMLInputElement>(null);
  const datasetRef = useRef<HTMLInputElement>(null);
  const savedMessageRef = useRef<HTMLDivElement>(null);
  const focusedSave = useRef<unknown>(null);
  const warningId = useId();

  const target = `${values.projectId}|${values.datasetId}`;
  const datasetChanged =
    values.projectId !== initial.projectId ||
    values.datasetId !== initial.datasetId;
  const projectError = !GCP_PROJECT_ID_PATTERN.test(values.projectId)
    ? "Skriv ID-en til GCP-prosjektet, for eksempel team-esyfo-prod-1a2b."
    : (mode === "setup" || datasetChanged) &&
        status.suggestedProjectId &&
        values.projectId !== status.suggestedProjectId
      ? `Bruk teamets prosjekt i Nais, ${status.suggestedProjectId}.`
      : undefined;
  const datasetError = BIGQUERY_DATASET_ID_PATTERN.test(values.datasetId)
    ? undefined
    : "Bruk bare bokstaver, tall og understrek, høyst 100 tegn.";
  const inputsValid = !projectError && !datasetError;
  // The API refuses free text the team may not export, also when an
  // existing destination still has it. Saving then turns it off.
  const includeFreeText = status.freeTextAvailable && values.includeFreeText;
  const next: DestinationValues = {
    projectId: values.projectId,
    datasetId: values.datasetId,
    includeFreeText,
  };
  const sqlTarget: SqlTarget = {
    projectId: values.projectId,
    datasetId: values.datasetId,
    team,
    serviceAccount: status.serviceAccount,
    location: status.location,
  };

  // The export may have been stopped or closed for the team since the page
  // got the status. The page then shows what applies now.
  const refreshIfGone = (result: BigQueryExportResult<unknown>) => {
    if (
      !result.ok &&
      (result.reason === "unavailable" || result.reason === "not-configured")
    )
      void queryClient.invalidateQueries({
        queryKey: bigQueryExportQueryKey(team),
      });
  };
  const verify = useMutation({
    mutationFn: (checked: { projectId: string; datasetId: string }) =>
      verifyBigQueryExport({ data: { team, ...checked } }),
    retry: false,
    onSuccess: refreshIfGone,
  });
  const save = useMutation({
    mutationFn: (saved: DestinationValues) =>
      saveBigQueryExport({ data: { team, ...saved } }),
    retry: false,
    onSuccess: (result) => {
      if (!result.ok) {
        refreshIfGone(result);
        return;
      }
      if (mode === "setup") {
        rememberTarget(team);
        onStarted?.();
      }
      queryClient.setQueryData(bigQueryExportQueryKey(team), result.value);
      void queryClient.invalidateQueries({
        queryKey: bigQueryExportQueryKey(team),
      });
    },
  });

  const checkButton = useFocusAfterLoading(verify.isPending);
  const saveButton = useFocusAfterLoading(save.isPending);

  const verifiedFor =
    verify.variables &&
    `${verify.variables.projectId}|${verify.variables.datasetId}`;
  const verification = verifiedFor === target ? verify : undefined;
  const verifiedOk =
    verification?.data?.ok === true && verification.data.value.ok;
  const saveResult =
    save.variables && valuesKey(save.variables) === valuesKey(next)
      ? save
      : undefined;

  // A failed server-side recheck supersedes the earlier green check.
  const rejected =
    saveResult?.data?.ok === false && saveResult.data.reason === "problems";
  const ready = mode === "setup" && inputsValid && verifiedOk && !rejected;
  const confirmation = useRef<HTMLDivElement>(null);
  const wasReady = useRef(false);
  useEffect(() => {
    if (wasReady.current === ready) return;
    wasReady.current = ready;
    if (document.activeElement !== document.body) return;
    const nextFocus = ready
      ? confirmation
      : rejected
        ? checkButton.ref
        : datasetRef;
    nextFocus.current?.focus();
  }, [ready, rejected, checkButton.ref]);

  // The save button turns disabled when nothing is left to save.
  useEffect(() => {
    if (mode !== "edit" || !save.data?.ok || focusedSave.current === save.data)
      return;
    focusedSave.current = save.data;
    savedMessageRef.current?.focus();
  }, [mode, save.data]);

  const editTarget = (
    changes: Partial<Pick<DestinationValues, "projectId" | "datasetId">>,
  ) => {
    const updated = { ...values, ...changes };
    if (mode === "setup") {
      verify.reset();
      save.reset();
      updated.includeFreeText = false;
      rememberTarget(team, updated);
    }
    setValues(updated);
  };

  const focusFirstInvalidField = () => {
    if (projectError) projectRef.current?.focus();
    else if (datasetError) datasetRef.current?.focus();
  };
  const runCheck = () => {
    setSubmitted(true);
    if (!inputsValid) return focusFirstInvalidField();
    if (verify.isPending || save.isPending) return;
    save.reset();
    verify.mutate({ projectId: values.projectId, datasetId: values.datasetId });
  };
  const submit = () => {
    setSubmitted(true);
    if (!inputsValid) return focusFirstInvalidField();
    if (save.isPending || (mode === "setup" && !ready)) return;
    save.mutate(next);
  };

  const fields = (
    <HGrid columns={{ xs: 1, md: 2 }} gap="space-16">
      <TextField
        ref={projectRef}
        readOnly={save.isPending}
        label="GCP-prosjekt"
        description={
          status.suggestedProjectId
            ? "Teamets prosjekt i Nais er fylt inn."
            : "Prosjekt-ID-en står i Nais Console under teamet."
        }
        value={values.projectId}
        onChange={(event) =>
          editTarget({ projectId: event.target.value.trim() })
        }
        onBlur={() =>
          setTouched((current) => ({ ...current, projectId: true }))
        }
        error={touched.projectId || submitted ? projectError : undefined}
        autoComplete="off"
        spellCheck={false}
      />
      <TextField
        ref={datasetRef}
        readOnly={save.isPending}
        label="Datasett"
        description="Et eget datasett bare for Lumi."
        value={values.datasetId}
        onChange={(event) =>
          editTarget({ datasetId: event.target.value.trim() })
        }
        onBlur={() =>
          setTouched((current) => ({ ...current, datasetId: true }))
        }
        error={touched.datasetId || submitted ? datasetError : undefined}
        autoComplete="off"
        spellCheck={false}
      />
    </HGrid>
  );

  const sql = <SetupSql target={sqlTarget} inputsValid={inputsValid} />;

  const freeText = status.freeTextAvailable ? (
    <div>
      <Checkbox
        checked={values.includeFreeText}
        disabled={save.isPending}
        onChange={(event) =>
          setValues({ ...values, includeFreeText: event.target.checked })
        }
        description="Fritekst kan inneholde navn og helseopplysninger. Lumi maskerer bare kjente mønstre som fødselsnummer."
      >
        Ta med fritekstsvar
      </Checkbox>
      <LiveRegion gap="space-8">
        {values.includeFreeText && (
          <InlineMessage status="warning" size="small">
            Tabellen fritekst skal ikke deles utenfor teamet. Sjekk at PVK-en og
            behandlingen i Behandlingskatalogen dekker fritekst.
          </InlineMessage>
        )}
      </LiveRegion>
    </div>
  ) : (
    <BodyShort size="small">
      Fritekst kan ikke eksporteres for teamet ennå. Ta kontakt i{" "}
      <ExternalLink href={LUMI_SLACK_URL}>#lumi</ExternalLink> hvis teamet
      trenger fritekst og har en PVK som dekker fritekst i BigQuery.
    </BodyShort>
  );

  const verificationFeedback = feedbackForVerification(verification, sqlTarget);
  const saveFeedback = feedbackForSave(saveResult, {
    mode,
    target: sqlTarget,
    savedMessageRef,
  });

  if (mode === "edit") {
    const changed =
      datasetChanged || includeFreeText !== initial.includeFreeText;
    const deleteWarning = datasetChanged
      ? `Når du lagrer, sletter Lumi tabellene i ${initial.projectId}.${initial.datasetId}. Views, dataprodukter, Metabase-spørsmål og datafortellinger som bruker dem, slutter å virke.`
      : initial.includeFreeText && !includeFreeText
        ? "Når du lagrer, sletter Lumi tabellen fritekst."
        : null;

    return (
      <VStack gap="space-16">
        {fields}
        {datasetChanged && (
          <ReadMore header="Opprett et nytt datasett">{sql}</ReadMore>
        )}
        {freeText}
        {deleteWarning && (
          <InlineMessage status="warning" size="small" id={warningId}>
            {deleteWarning}
          </InlineMessage>
        )}
        <div>
          <Button
            ref={saveButton.ref}
            type="button"
            size="small"
            onClick={() => {
              saveButton.remember();
              submit();
            }}
            loading={save.isPending}
            disabled={!changed}
            aria-describedby={deleteWarning ? warningId : undefined}
          >
            Lagre endringer
          </Button>
          <ActionFeedback
            result={saveFeedback.result}
            error={saveFeedback.error}
          />
          {/* Focused when it appears, so it is not also put in a live region. */}
          {saveFeedback.focused}
        </div>
      </VStack>
    );
  }

  if (ready)
    return (
      <VStack gap={{ xs: "space-12", md: "space-16" }}>
        <Box background="success-soft" borderRadius="8" padding="space-12">
          <VStack gap="space-4">
            <InlineMessage
              ref={confirmation}
              tabIndex={-1}
              status="success"
              size="small"
            >
              Datasettet er klart. Lumi kan lage tabeller i det.
            </InlineMessage>
            <HStack gap="space-8" justify="space-between" align="center" wrap>
              <code>
                {values.projectId}.{values.datasetId}
              </code>
              <Button
                type="button"
                size="xsmall"
                variant="tertiary"
                disabled={save.isPending}
                onClick={() => editTarget({})}
              >
                Endre datasett
              </Button>
            </HStack>
          </VStack>
        </Box>
        <Heading level="2" size="medium">
          {status.freeTextAvailable
            ? "Velg innhold og start"
            : "Start eksporten uten fritekst"}
        </Heading>
        <BodyLong size="small">
          Lumi eksporterer vurderinger og valg fra alle teamets surveyer de
          siste tolv månedene. Oppdater teamets kopi av E726 og behandlingen i
          Behandlingskatalogen før dere starter.
        </BodyLong>
        {freeText}
        <div>
          <Button
            ref={saveButton.ref}
            type="button"
            onClick={() => {
              saveButton.remember();
              submit();
            }}
            loading={save.isPending}
          >
            Start eksporten
          </Button>
          <ActionFeedback
            result={saveFeedback.result}
            error={saveFeedback.error}
          />
        </div>
      </VStack>
    );

  return (
    <VStack gap="space-20">
      <Heading level="2" size="medium">
        Sett opp eksporten
      </Heading>
      {fields}
      <BodyLong size="small" id={warningId}>
        Lumi sjekker at datasettet tilhører teamet og bare brukes til Lumi. For
        å teste skrivetilgangen oppretter og sletter Lumi en tom testtabell.
      </BodyLong>
      <div>
        <Button
          ref={checkButton.ref}
          type="button"
          aria-describedby={warningId}
          onClick={() => {
            checkButton.remember();
            runCheck();
          }}
          loading={verify.isPending}
          disabled={save.isPending}
        >
          Sjekk tilkoblingen
        </Button>
        <ActionFeedback {...(rejected ? saveFeedback : verificationFeedback)} />
      </div>
      {!verification && (
        <ReadMore header="Opprett et nytt datasett">{sql}</ReadMore>
      )}
    </VStack>
  );
}

interface MutationView<T> {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  data: BigQueryExportResult<T> | undefined;
}

interface Feedback {
  result?: ReactNode;
  error?: ReactNode;
  /** A result that gets focus when it appears, outside any live region. */
  focused?: ReactNode;
}

function feedbackForVerification(
  mutation: MutationView<BigQueryExportVerification> | undefined,
  target: SqlTarget,
): Feedback {
  if (!mutation || mutation.isPending) return {};
  if (mutation.isError)
    return {
      error: writeErrorText(
        mutation.error,
        "Lumi fikk ikke sjekket tilkoblingen. Prøv igjen.",
      ),
    };
  const result = mutation.data;
  if (!result) return {};
  if (!result.ok) return { error: FAILURE_TEXTS[result.reason] };
  if (result.value.ok) return {};
  return {
    result: (
      <ProblemList
        problems={result.value.problems}
        target={target}
        mode="setup"
        heading="Dette må ordnes først"
      />
    ),
  };
}

function feedbackForSave(
  mutation: MutationView<BigQueryExportStatus> | undefined,
  {
    mode,
    target,
    savedMessageRef,
  }: {
    mode: Mode;
    target: SqlTarget;
    savedMessageRef: Ref<HTMLDivElement>;
  },
): Feedback {
  if (!mutation || mutation.isPending) return {};
  if (mutation.isError)
    return {
      error: writeErrorText(
        mutation.error,
        mode === "setup"
          ? "Lumi fikk ikke startet eksporten. Prøv igjen."
          : "Lumi fikk ikke lagret endringene. Prøv igjen.",
      ),
    };
  const result = mutation.data;
  if (!result) return {};
  if (result.ok)
    return mode === "edit"
      ? {
          focused: (
            <InlineMessage
              ref={savedMessageRef}
              tabIndex={-1}
              status="success"
              size="small"
            >
              Endringene er lagret. Lumi oppdaterer tabellene i løpet av noen
              minutter.
            </InlineMessage>
          ),
        }
      : {};
  if (result.reason === "problems" && result.problems?.length)
    return {
      result: (
        <ProblemList
          problems={result.problems}
          target={target}
          mode={mode}
          heading="Dette må ordnes først"
        />
      ),
    };
  return { error: FAILURE_TEXTS[result.reason] };
}
