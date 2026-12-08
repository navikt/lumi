import { ChevronDownIcon } from "@navikt/aksel-icons";
import {
  BodyLong,
  BodyShort,
  Button,
  Detail,
  Heading,
  HStack,
  InfoCard,
  LocalAlert,
  Modal,
  Popover,
  VStack,
} from "@navikt/ds-react";
import type { SurveyDocumentV1, SurveyQuestionV1 } from "@navikt/lumi-survey";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SurveyTypeIcon,
  surveyTypeColor,
} from "~/components/shared/SurveyTypeMark";
import {
  availableTypeChanges,
  fixedQuestionRole,
  fixedQuestions,
  getSpecializedAuthoringContractIssues,
  repairSpecializedSurveyDocument,
  type SurveyTypeChange,
} from "~/utils/surveyDocument";
import { surveyTypeId, surveyTypeName, surveyTypes } from "~/utils/surveyType";
import styles from "./SurveyTypeChange.module.css";

function changeLabel(target: SurveyTypeChange) {
  return `Bytt til ${surveyTypeName(target)}`;
}

/** The change that leaves no question fixed. */
export const CHANGE_TO_CUSTOM = changeLabel("custom");

/** What the author can change in the fixed questions of a type. */
function editableInFixed(type: SurveyDocumentV1["type"]) {
  return type === "topTasks" || type === "taskPriority"
    ? "ordlyden og oppgavene på listen"
    : "ordlyden";
}

/** What the dashboard no longer shows when the draft becomes Custom. */
const lostInCustom = {
  discovery: "oversikten over oppgavene som går igjen",
  topTasks: "oversikten over hvor mange som fikk gjort hver oppgave",
  taskPriority: "rangeringen av oppgavene",
} as const;

interface TypeChangeContext {
  survey: SurveyDocumentV1;
  changes: SurveyTypeChange[];
  /** Asks the author to confirm the change before it is made. */
  request: (target: SurveyTypeChange, questionId?: string) => void;
  repair: (document: SurveyDocumentV1) => void;
  typeButton: RefObject<HTMLButtonElement | null>;
}

const Context = createContext<TypeChangeContext | undefined>(undefined);

/** Opens the change to Custom, when the draft can make it. */
export function useChangeToCustom() {
  const context = useContext(Context);
  return context?.changes.includes("custom")
    ? (questionId?: string) => context.request("custom", questionId)
    : undefined;
}

export function questionPromptId(id: string) {
  return `survey-question-prompt-${id}`;
}

function QuestionList({ questions }: { questions: SurveyQuestionV1[] }) {
  return (
    <ul className={styles.questionList}>
      {questions.map((question) => (
        <li key={question.id}>
          {question.prompt.trim()
            ? `«${question.prompt.trim()}»`
            : "Spørsmål uten tekst"}
        </li>
      ))}
    </ul>
  );
}

/**
 * Owns the change of survey type for one draft: which changes exist, the
 * confirmation, and where focus goes afterwards. The type button, the notice
 * on a fixed question and the warning about broken fixed questions read it
 * from here, so they can sit where they belong in the editor.
 */
export function SurveyTypeChangeProvider({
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
  const typeButton = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<{
    target: SurveyTypeChange;
    questionId?: string;
  } | null>(null);
  const changes = useMemo(() => availableTypeChanges(survey), [survey]);
  const request = useCallback(
    (target: SurveyTypeChange, questionId?: string) =>
      setPending({ target, questionId }),
    [],
  );
  const context = useMemo(
    () => ({ survey, changes, request, repair: onRepair, typeButton }),
    [survey, changes, request, onRepair],
  );

  const type = surveyTypeId(survey.type);
  const name = surveyTypeName(type);
  const target = pending?.target;
  const fixedNow = fixedQuestions(survey);
  const fixedAfter = target ? fixedQuestions({ ...survey, type: target }) : [];
  const one = (target === "custom" ? fixedNow : fixedAfter).length === 1;

  function close(confirmed: boolean) {
    if (!pending) return;
    const prompt = pending.questionId
      ? document.getElementById(questionPromptId(pending.questionId))
      : null;
    if (confirmed) onChange({ ...survey, type: pending.target });
    setPending(null);
    // The control that opened the dialog can be gone: the notice on a fixed
    // question leaves with the lock, and the type's popover has closed.
    requestAnimationFrame(() => {
      if (confirmed && prompt?.isConnected) prompt.focus();
      else if (!pending.questionId) typeButton.current?.focus();
    });
  }

  return (
    <Context.Provider value={context}>
      {children}
      <Modal
        open={pending !== null}
        onClose={() => close(false)}
        header={{ heading: target ? `${changeLabel(target)}?` : "" }}
        width="small"
      >
        <Modal.Body>
          {target === "custom" ? (
            <VStack gap="space-12">
              <BodyLong>
                Alle spørsmålene følger med, også reglene for hvem som får dem.
                {fixedNow.length > 0 &&
                  ` Etter byttet er ${one ? "dette spørsmålet ikke lenger fast" : "disse spørsmålene ikke lenger faste"}:`}
              </BodyLong>
              {fixedNow.length > 0 && <QuestionList questions={fixedNow} />}
              <BodyLong>
                Dashboardet viser da svarene på hvert spørsmål
                {type in lostInCustom &&
                  `, uten ${lostInCustom[type as keyof typeof lostInCustom]}`}
                .
              </BodyLong>
              {fixedNow.length > 0 && (
                <BodyLong>
                  Du kan bytte tilbake til {name} så lenge du bare endrer{" "}
                  {editableInFixed(type)} i{" "}
                  {one ? "dette spørsmålet" : "disse spørsmålene"}.
                </BodyLong>
              )}
            </VStack>
          ) : target ? (
            <VStack gap="space-12">
              <BodyLong>
                {surveyTypes[target].asks} {surveyTypes[target].shows}
              </BodyLong>
              <BodyLong>
                {one
                  ? "Dette spørsmålet blir fast:"
                  : "Disse spørsmålene blir faste:"}
              </BodyLong>
              <QuestionList questions={fixedAfter} />
              <BodyLong>
                Sjekk at {one ? "det" : "de"} fortsatt spør om det samme. Du kan
                endre ordlyden også etter byttet.
              </BodyLong>
            </VStack>
          ) : null}
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" onClick={() => close(true)}>
            {target ? changeLabel(target) : null}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => close(false)}
          >
            Avbryt
          </Button>
        </Modal.Footer>
      </Modal>
    </Context.Provider>
  );
}

/**
 * The draft's survey type beside its name. Opens what the type asks, what the
 * dashboard shows, which questions are fixed and the changes the draft can
 * make.
 */
export function SurveyTypeButton() {
  const context = useContext(Context);
  const [open, setOpen] = useState(false);
  if (!context) return null;
  const { survey, changes, request, typeButton } = context;
  const type = surveyTypeId(survey.type);
  const { name, asks, shows } = surveyTypes[type];
  const fixed = fixedQuestions(survey);
  return (
    <>
      <Button
        ref={typeButton}
        type="button"
        size="small"
        variant="secondary"
        data-color={surveyTypeColor(type)}
        icon={<SurveyTypeIcon type={type} />}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <span className={styles.typeButtonLabel}>
          <span className={styles.srOnly}>Surveytype:</span> {name}
          <ChevronDownIcon aria-hidden />
        </span>
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorEl={typeButton.current}
        placement="bottom-start"
        role="dialog"
        aria-label={`Surveytype: ${name}`}
      >
        {open && (
          <Popover.Content className={styles.typePopover}>
            <VStack gap="space-16">
              <VStack gap="space-4">
                <div>
                  <Detail textColor="subtle">SURVEYTYPE</Detail>
                  <Heading size="xsmall" level="2">
                    {name}
                  </Heading>
                </div>
                <BodyLong size="small">
                  {asks} {shows}
                </BodyLong>
              </VStack>
              {fixed.length > 0 ? (
                <VStack gap="space-4">
                  <BodyShort size="small" weight="semibold">
                    {fixed.length === 1 ? "Fast spørsmål" : "Faste spørsmål"}
                  </BodyShort>
                  <QuestionList questions={fixed} />
                  <BodyShort size="small" textColor="subtle">
                    I {fixed.length === 1 ? "dette" : "disse"} kan du bare endre{" "}
                    {editableInFixed(type)}.
                  </BodyShort>
                </VStack>
              ) : (
                <BodyShort size="small">
                  {name} har ingen faste spørsmål.
                  {changes.length > 0 &&
                    ` Spørsmålene passer fortsatt til ${changes.map(surveyTypeName).join(" og ")}.`}
                </BodyShort>
              )}
              {changes.length > 0 && (
                <HStack gap="space-8" wrap>
                  {changes.map((target) => (
                    <Button
                      key={target}
                      type="button"
                      size="small"
                      variant="secondary"
                      data-color="neutral"
                      onClick={() => {
                        setOpen(false);
                        request(target);
                      }}
                    >
                      {changeLabel(target)}
                    </Button>
                  ))}
                </HStack>
              )}
              <BodyShort size="small" textColor="subtle">
                En annen surveytype velger du når du starter et nytt utkast.
              </BodyShort>
            </VStack>
          </Popover.Content>
        )}
      </Popover>
    </>
  );
}

/** Says why a question is fixed, and offers the way out. */
export function FixedQuestionNotice({
  surveyType,
  questionId,
}: {
  surveyType: SurveyDocumentV1["type"];
  questionId: string;
}) {
  const changeToCustom = useChangeToCustom();
  const role = fixedQuestionRole(surveyType, questionId);
  if (!role) return null;
  const name = surveyTypeName(surveyType);
  return (
    <InfoCard data-color={surveyTypeColor(surveyType)} size="small">
      <InfoCard.Header icon={<SurveyTypeIcon type={surveyType} />}>
        <InfoCard.Title as="h3">Fast spørsmål i {name}</InfoCard.Title>
      </InfoCard.Header>
      <InfoCard.Content>
        <VStack gap="space-12" align="start">
          <BodyLong size="small">
            Dashboardet bruker svarene til å {role.purpose}. Her kan du bare
            endre {role.editable}.
            {changeToCustom && " I Custom er ingen spørsmål faste."}
          </BodyLong>
          {changeToCustom && (
            <Button
              type="button"
              size="small"
              variant="secondary"
              data-color="neutral"
              onClick={() => changeToCustom(questionId)}
            >
              {CHANGE_TO_CUSTOM}
            </Button>
          )}
        </VStack>
      </InfoCard.Content>
    </InfoCard>
  );
}

/** Shown while the fixed questions no longer fit the draft's survey type. */
export function SurveyTypeIssues({ className }: { className?: string }) {
  const context = useContext(Context);
  const survey = context?.survey;
  const issues = useMemo(
    () => (survey ? getSpecializedAuthoringContractIssues(survey) : []),
    [survey],
  );
  const repaired = useMemo(
    () =>
      survey && issues.length
        ? repairSpecializedSurveyDocument(survey)
        : survey,
    [issues, survey],
  );
  if (!context || !survey || !repaired || issues.length === 0) return null;
  const name = surveyTypeName(survey.type);
  return (
    <LocalAlert status="warning" className={className}>
      <LocalAlert.Header>
        <LocalAlert.Title as="h2">
          De faste spørsmålene passer ikke lenger til {name}
        </LocalAlert.Title>
      </LocalAlert.Header>
      <LocalAlert.Content>
        <VStack gap="space-12">
          <ul className={styles.issueList}>
            {issues.map((issue) => (
              <li key={issue.message}>{issue.message}</li>
            ))}
          </ul>
          {repaired === survey && (
            <BodyLong>
              Slett spørsmålet med den eldre ID-en hvis utkastet fortsatt skal
              være {name}. Bytt til Custom hvis du vil beholde det.
            </BodyLong>
          )}
          <HStack gap="space-8" wrap>
            {repaired !== survey && (
              <Button
                type="button"
                variant="secondary"
                data-color="neutral"
                size="small"
                onClick={() => context.repair(repaired)}
              >
                Gjenopprett de faste spørsmålene
              </Button>
            )}
            <Button
              type="button"
              variant="tertiary"
              data-color="neutral"
              size="small"
              onClick={() => context.request("custom")}
            >
              {CHANGE_TO_CUSTOM}
            </Button>
          </HStack>
        </VStack>
      </LocalAlert.Content>
    </LocalAlert>
  );
}
