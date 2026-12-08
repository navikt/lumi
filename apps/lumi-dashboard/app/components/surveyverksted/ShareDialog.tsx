import { CheckmarkCircleIcon, LinkIcon } from "@navikt/aksel-icons";
import {
  Alert,
  BodyShort,
  Button,
  CopyButton,
  Detail,
  HStack,
  Loader,
  Modal,
  VStack,
} from "@navikt/ds-react";
import type { SurveyDocumentV1 } from "@navikt/lumi-survey";
import { Link } from "@tanstack/react-router";
import { SurveyTypeTag } from "~/components/shared/SurveyTypeMark";
import type {
  SurveyAuthoringRevision,
  SurveyAuthoringRevisionSummary,
} from "~/types/surveyAuthoring";
import { LUMI_API_WRITE_TIMEOUT_MESSAGE } from "~/utils/apiErrorMessages";
import { analyticalStructure } from "~/utils/surveyRevision";
import { surveyTypeName } from "~/utils/surveyType";
import styles from "./verksted.module.css";

export type ShareStatus =
  | "ready"
  | "saving"
  | "invalid"
  | "conflict"
  | "missing"
  | "save-uncertain"
  | "save-error";

export interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  status: ShareStatus;
  validationMessage: string | null;
  validationLocation: { pageNumber: number; questionNumber: number } | null;
  nextRevisionNumber: number | null;
  stats: { pages: number; questions: number };
  revisions: SurveyAuthoringRevisionSummary[];
  document: SurveyDocumentV1;
  surveyId: string;
  team: string;
  comparisonStatus: "ready" | "loading" | "unavailable";
  previousRevision: SurveyAuthoringRevision | undefined;
  freezing: boolean;
  freezeError: string | null;
  onFreeze: () => void;
  onOpenSettings: () => void;
  saveErrorMessage: string | null;
  onRetrySave: () => void;
}

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleString("nb-NO", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function revisionUrl(revisionId: string, team: string): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/surveyverksted/revisions/${revisionId}?team=${encodeURIComponent(team)}`;
}

/**
 * The "create release" moment: freezing the draft into an immutable,
 * shareable revision. Publishes nothing — the developer takes it into code.
 */
export function ShareDialog({
  open,
  onClose,
  status,
  validationMessage,
  validationLocation,
  nextRevisionNumber,
  comparisonStatus,
  previousRevision,
  document,
  surveyId,
  stats,
  revisions,
  team,
  freezing,
  freezeError,
  onFreeze,
  onOpenSettings,
  saveErrorMessage,
  onRetrySave,
}: ShareDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      header={{ heading: "Del med utvikler", closeButton: true }}
      width={480}
    >
      <Modal.Body>
        <VStack gap="space-20">
          {status === "conflict" ? (
            <Alert variant="error">
              Utkastet er endret et annet sted, for eksempel i en annen fane.
              Last siden på nytt før du deler.
            </Alert>
          ) : status === "save-uncertain" ? (
            <Alert variant="warning">
              {saveErrorMessage ?? LUMI_API_WRITE_TIMEOUT_MESSAGE}
            </Alert>
          ) : status === "save-error" ? (
            <Alert variant="error">
              <BodyShort spacing>
                Utkastet ble ikke lagret
                {saveErrorMessage ? `: ${saveErrorMessage}` : ""}. Du kan dele
                når endringene er lagret.
              </BodyShort>
              <Button
                type="button"
                variant="secondary-neutral"
                size="small"
                onClick={onRetrySave}
              >
                Prøv å lagre igjen
              </Button>
            </Alert>
          ) : status === "missing" ? (
            <Alert variant="warning">
              <BodyShort spacing>
                Utkastet mangler navn eller survey-ID, så det kan ikke lagres
                eller deles ennå.
              </BodyShort>
              <Button
                type="button"
                variant="secondary-neutral"
                size="small"
                onClick={onOpenSettings}
              >
                Åpne innstillinger
              </Button>
            </Alert>
          ) : status === "invalid" ? (
            <Alert variant="warning">
              <BodyShort weight="semibold" spacing>
                Utkastet har en feil som må rettes først
                {validationLocation
                  ? ` (side ${validationLocation.pageNumber}, spørsmål ${validationLocation.questionNumber})`
                  : ""}
                .
              </BodyShort>
              <BodyShort size="small">{validationMessage}</BodyShort>
            </Alert>
          ) : status === "saving" ? (
            <HStack gap="space-8" align="center">
              <Loader size="small" title="Lagrer utkastet" />
              <BodyShort size="small">
                Lagrer utkastet … Du kan dele når alt er lagret.
              </BodyShort>
            </HStack>
          ) : (
            <div className={styles.shareReady}>
              <CheckmarkCircleIcon aria-hidden />
              <div>
                <BodyShort weight="semibold">
                  {nextRevisionNumber === null
                    ? "Klar til å dele en ny versjon"
                    : `Klar til å dele versjon ${nextRevisionNumber}`}
                </BodyShort>
                <HStack gap="space-8" align="center">
                  <SurveyTypeTag type={document.type} size="xsmall" />
                  <BodyShort size="small" textColor="subtle">
                    {stats.questions} spørsmål på {stats.pages}{" "}
                    {stats.pages === 1 ? "side" : "sider"}
                  </BodyShort>
                </HStack>
              </div>
            </div>
          )}

          {open && status === "ready" && (
            <SurveyIdGuidance
              document={document}
              surveyId={surveyId}
              revisions={revisions}
              comparisonStatus={comparisonStatus}
              previousRevision={previousRevision}
              onOpenSettings={onOpenSettings}
            />
          )}
          <BodyShort size="small" textColor="subtle">
            Teamet får en fast lenke til denne versjonen. Brukerne ser
            endringene når utvikleren tar versjonen i bruk i appen.
          </BodyShort>

          {freezeError ? <Alert variant="error">{freezeError}</Alert> : null}

          {revisions.length > 0 ? (
            <div>
              <Detail as="p" className={styles.eyebrow}>
                DELTE VERSJONER
              </Detail>
              <ol className={styles.revisionList}>
                {revisions.map((revision) => (
                  <li key={revision.id} className={styles.revisionRow}>
                    <Link
                      to="/surveyverksted/revisions/$revisionId"
                      params={{ revisionId: revision.id }}
                      search={{ team }}
                      className={styles.revisionLink}
                    >
                      <span className={styles.revisionNumber}>
                        {String(revision.revisionNumber).padStart(2, "0")}
                      </span>
                      <span>
                        <BodyShort as="span" size="small" weight="semibold">
                          Versjon {revision.revisionNumber}
                        </BodyShort>
                        <Detail as="span" className={styles.revisionMeta}>
                          {formatTimestamp(revision.createdAt)}
                        </Detail>
                      </span>
                    </Link>
                    <CopyButton
                      size="xsmall"
                      copyText={revisionUrl(revision.id, team)}
                      title={`Kopier lenken til versjon ${revision.revisionNumber}`}
                      icon={<LinkIcon aria-hidden />}
                    />
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </VStack>
      </Modal.Body>
      <Modal.Footer>
        <Button
          type="button"
          disabled={status !== "ready" || comparisonStatus === "loading"}
          loading={freezing}
          onClick={onFreeze}
        >
          {nextRevisionNumber === null
            ? "Del en ny versjon"
            : `Del versjon ${nextRevisionNumber}`}
        </Button>
        <Button type="button" variant="tertiary" onClick={onClose}>
          Avbryt
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

function SurveyIdGuidance({
  document,
  surveyId,
  revisions,
  previousRevision: before,
  comparisonStatus,
  onOpenSettings,
}: Pick<
  ShareDialogProps,
  | "document"
  | "surveyId"
  | "revisions"
  | "previousRevision"
  | "comparisonStatus"
  | "onOpenSettings"
>) {
  const latest = revisions[0];
  const changed =
    before &&
    analyticalStructure(before.document) !== analyticalStructure(document);
  const previousType = before && surveyTypeName(before.document.type);
  const type = surveyTypeName(document.type);
  return (
    <VStack gap="space-4" align="start">
      <BodyShort size="small" weight="semibold">
        Survey-ID i kodeeksempelet
      </BodyShort>
      <BodyShort size="small">
        <code>{surveyId}</code>
      </BodyShort>
      {latest && latest.surveyId !== surveyId && (
        <BodyShort size="small">
          Versjon {latest.revisionNumber} brukte <code>{latest.surveyId}</code>.
          Svar under de to ID-ene vises hver for seg i dashboardet.
        </BodyShort>
      )}
      <div role="status">
        {changed ? (
          <Alert variant="warning" size="small">
            {previousType !== type
              ? `Surveytypen er endret fra ${previousType} i versjon ${before.revisionNumber} til ${type}.`
              : `Spørsmålene eller måten de besvares på, er endret siden versjon ${before.revisionNumber} med denne ID-en.`}{" "}
            Har appen fått svar med den forrige versjonen, må den bruke en ny
            survey-ID. Svarene som finnes, blir liggende på den gamle ID-en.
          </Alert>
        ) : (
          <BodyShort size="small" textColor="subtle">
            {comparisonStatus === "loading"
              ? "Sammenligner med tidligere delt versjon. "
              : ""}
            {comparisonStatus === "unavailable"
              ? "Kunne ikke hente tidligere delt versjon. "
              : ""}
            Sjekk hvilken ID appen bruker. Har appen fått svar, må den bruke en
            ny survey-ID hvis du endrer spørsmålene eller måten de besvares på.
          </BodyShort>
        )}
      </div>
      <Button
        type="button"
        variant="tertiary"
        size="small"
        onClick={onOpenSettings}
      >
        Endre survey-ID
      </Button>
    </VStack>
  );
}
