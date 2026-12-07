import {
  Alert,
  BodyShort,
  Box,
  Button,
  Heading,
  HStack,
  Modal,
  VStack,
} from "@navikt/ds-react";
import type { SurveyDocumentV1 } from "@navikt/lumi-survey";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  availableReportChanges,
  type EditableReport,
  getSpecializedAuthoringContractIssues,
  repairSpecializedSurveyDocument,
} from "~/utils/surveyDocument";
import { surveyReportName } from "~/utils/surveyReport";

const reportDescription = {
  custom: "Custom oppsummerer svarene på hvert spørsmål.",
  discovery:
    "Discovery viser hvilke oppgaver brukerne beskriver med egne ord, og om de fikk gjort det de kom for.",
  topTasks:
    "Top Tasks viser hvor mange som lyktes med hver oppgave på listen deres.",
  taskPriority:
    "Task Priority rangerer oppgavene etter hvor mange stemmer de fikk.",
  rating: "Vurdering viser hvordan brukerne vurderer tjenesten over tid.",
} as const;

const reportDetail = {
  discovery: "oversikten over oppgavene brukerne beskriver og om de lyktes",
  topTasks: "oversikten over hvor mange som lyktes med hver oppgave",
  taskPriority: "rangeringen av oppgavene etter antall stemmer",
} as const;

const returnRequirement = {
  discovery:
    "Spørsmålene om hva brukeren kom for å gjøre og om det gikk, blir faste.",
  topTasks:
    "Spørsmålene om oppgaven brukeren valgte og om det gikk, blir faste.",
  taskPriority: "Spørsmålet der brukeren stemmer på oppgaver, blir fast.",
} as const;

const CustomReportContext = createContext<
  ((questionId?: string) => void) | undefined
>(undefined);

export function useChangeToCustomReport() {
  return useContext(CustomReportContext);
}

export function questionPromptId(id: string) {
  return `survey-question-prompt-${id}`;
}

export function ChangeToCustomReportButton({
  questionId,
}: {
  questionId: string;
}) {
  const open = useChangeToCustomReport();
  if (!open) return null;
  return (
    <Button
      type="button"
      size="small"
      variant="tertiary"
      onClick={() => open(questionId)}
    >
      Bytt til egne spørsmål
    </Button>
  );
}

export function SurveyReportChoice({
  survey,
  onChange,
  onRepair,
  children,
}: {
  survey: SurveyDocumentV1;
  onChange: (document: SurveyDocumentV1) => void;
  onRepair: (document: SurveyDocumentV1) => void;
  children: ReactNode;
}) {
  const type = survey.type ?? "custom";
  const heading = useRef<HTMLHeadingElement>(null);
  const [pending, setPending] = useState<{
    target: EditableReport;
    questionId?: string;
  } | null>(null);
  const changes = useMemo(() => availableReportChanges(survey), [survey]);
  const issues = useMemo(
    () => getSpecializedAuthoringContractIssues(survey),
    [survey],
  );
  const repaired = useMemo(
    () => (issues.length ? repairSpecializedSurveyDocument(survey) : survey),
    [issues, survey],
  );
  const openCustom = useCallback(
    (questionId?: string) => setPending({ target: "custom", questionId }),
    [],
  );
  const currentName = surveyReportName(type);
  const target = pending?.target;
  const action =
    target === "custom"
      ? "Bytt til egne spørsmål"
      : `Bruk ${surveyReportName(target)}`;
  function confirm() {
    if (!pending || !changes.includes(pending.target)) return;
    const prompt = pending.questionId
      ? document.getElementById(questionPromptId(pending.questionId))
      : null;
    onChange({ ...survey, type: pending.target });
    setPending(null);
    // The inline button disappears when the question becomes editable.
    requestAnimationFrame(() =>
      (prompt?.isConnected ? prompt : heading.current)?.focus(),
    );
  }
  return (
    <CustomReportContext.Provider value={openCustom}>
      <Box
        as="section"
        aria-label="Rapport i dashboardet"
        paddingBlock="space-12"
        paddingInline="space-24"
        background="default"
        borderWidth="0 0 1"
        borderColor="neutral-subtle"
      >
        <HStack align="center" gap="space-16" justify="space-between" wrap>
          <VStack gap="space-4">
            <Heading ref={heading} size="xsmall" level="2" tabIndex={-1}>
              Rapport i dashboardet · {currentName}
            </Heading>
            <BodyShort size="small">{reportDescription[type]}</BodyShort>
          </VStack>
          {issues.length === 0 && (
            <HStack gap="space-8" wrap>
              {changes.map((choice) => (
                <Button
                  key={choice}
                  type="button"
                  size="small"
                  variant="secondary"
                  onClick={() => setPending({ target: choice })}
                >
                  {choice === "custom"
                    ? "Bytt til egne spørsmål"
                    : `Bruk ${surveyReportName(choice)}`}
                </Button>
              ))}
            </HStack>
          )}
        </HStack>
        {issues.length > 0 && (
          <Box marginBlock="space-12 space-0">
            <Alert variant="warning">
              <VStack gap="space-8">
                <BodyShort weight="semibold">
                  For å dele utkastet med {currentName} må dere rette disse
                  spørsmålene.
                </BodyShort>
                <ul>
                  {issues.map((issue) => (
                    <li key={issue.message}>{issue.message}</li>
                  ))}
                </ul>
                {repaired === survey && (
                  <BodyShort>
                    Fjern spørsmålet med eldre ID hvis dere vil bruke{" "}
                    {currentName}. Bytt til egne spørsmål hvis dere vil beholde
                    det.
                  </BodyShort>
                )}
                <HStack gap="space-8" wrap>
                  {repaired !== survey && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="small"
                      onClick={() => onRepair(repaired)}
                    >
                      Gjenopprett spørsmål for {currentName}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="tertiary"
                    size="small"
                    onClick={() => openCustom()}
                  >
                    Bytt til egne spørsmål
                  </Button>
                </HStack>
              </VStack>
            </Alert>
          </Box>
        )}
      </Box>
      {children}
      <Modal
        open={pending !== null}
        onClose={() => setPending(null)}
        header={{ heading: `${action}?` }}
        width="small"
      >
        <Modal.Body>
          <VStack gap="space-12">
            {target === "custom" ? (
              <>
                <BodyShort>
                  Du beholder spørsmålene og svarreglene. Du kan deretter endre
                  eller slette de faste spørsmålene.
                </BodyShort>
                <BodyShort>
                  Hvis dere tar utkastet i bruk, viser Custom en oppsummering
                  per spørsmål.{" "}
                  {type !== "custom" && type !== "rating" && (
                    <>
                      Da faller {reportDetail[type]} i {currentName} bort fra
                      den nye rapporten.
                    </>
                  )}
                </BodyShort>
              </>
            ) : target ? (
              <>
                <BodyShort>
                  {reportDescription[target]} {returnRequirement[target]}
                </BodyShort>
                <BodyShort>
                  Sjekk at ordlyden fortsatt måler dette før du velger
                  rapporten.
                </BodyShort>
              </>
            ) : null}
          </VStack>
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" onClick={confirm}>
            {action}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setPending(null)}
          >
            Avbryt
          </Button>
        </Modal.Footer>
      </Modal>
    </CustomReportContext.Provider>
  );
}
