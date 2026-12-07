import {
  MenuElipsisVerticalIcon,
  PencilIcon,
  TrashIcon,
} from "@navikt/aksel-icons";
import {
  ActionMenu,
  Alert,
  BodyShort,
  Box,
  Button,
  Heading,
  HStack,
  Loader,
  Radio,
  RadioGroup,
  Select,
  Tag,
  TextField,
  VStack,
} from "@navikt/ds-react";
import {
  createDiscoverySurveyDocument,
  createTaskPrioritySurveyDocument,
  createTopTasksSurveyDocument,
  type SurveyDocumentV1,
} from "@navikt/lumi-survey";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { DeleteDraftDialog } from "~/components/surveyverksted/DeleteDraftDialog";
import { DemoReadOnlyNotice } from "~/components/surveyverksted/DemoReadOnlyNotice";
import {
  createSurveyAuthoringProjectServerFn,
  deleteSurveyAuthoringProjectServerFn,
  fetchSurveyAuthoringAccessServerFn,
  fetchSurveyAuthoringProjectsServerFn,
  fetchTeamsServerFn,
} from "~/server/actions";
import {
  FLOATING_PANEL_PRESENTATION,
  type SurveyAuthoringLatestRevision,
  type SurveyAuthoringProjectSummary,
  type SurveyAuthoringRevisionDetail,
} from "~/types/surveyAuthoring";
import { isPublicDemoReadOnlyError } from "~/utils/publicDemo";
import {
  SURVEY_TEMPLATE_PLACEHOLDER_LABELS,
  SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE,
  suggestSurveyId,
} from "~/utils/surveyDocument";
import { surveyReportName } from "~/utils/surveyReport";
import styles from "./surveyverksted.module.css";

const searchSchema = z.object({ team: z.string().optional() });

function formatProjectDate(value: string): string {
  return new Intl.DateTimeFormat("nb-NO", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Oslo",
  }).format(new Date(value));
}

/**
 * Where a survey is in its life: never shared, shared and unchanged since,
 * or shared with newer edits waiting in the draft. The draft version the
 * revision was frozen from is the only state needed to tell the last two
 * apart.
 */
export type ProjectStatus =
  | { kind: "draft" }
  | {
      kind: "shared" | "shared-with-changes";
      revision: SurveyAuthoringLatestRevision;
    };

export function projectStatus(
  project: SurveyAuthoringProjectSummary,
): ProjectStatus {
  const revision = project.latestRevision;
  if (!revision) return { kind: "draft" };
  return {
    kind:
      project.draftVersion > revision.draftVersion
        ? "shared-with-changes"
        : "shared",
    revision,
  };
}

function ProjectCardBody({
  project,
  status,
}: {
  project: SurveyAuthoringProjectSummary;
  status: ProjectStatus;
}) {
  return (
    <>
      <div>
        <Heading size="small" level="3">
          {project.name}
        </Heading>
        <BodyShort size="small" textColor="subtle" className={styles.projectId}>
          {project.surveyId}
        </BodyShort>
        <div className={styles.projectStatus}>
          {status.kind === "draft" ? (
            <Tag variant="neutral" size="xsmall">
              Utkast
            </Tag>
          ) : (
            <Tag variant="success" size="xsmall">
              Delt · versjon {status.revision.revisionNumber}
            </Tag>
          )}
          {status.kind === "shared-with-changes" ? (
            <Tag variant="warning" size="xsmall">
              Utkastet har nye endringer
            </Tag>
          ) : null}
        </div>
      </div>
      <div className={styles.projectMetaColumn}>
        <BodyShort size="small" textColor="subtle">
          {status.kind === "draft"
            ? `Sist endret ${formatProjectDate(project.updatedAt)}`
            : `Delt ${formatProjectDate(status.revision.createdAt)}`}
        </BodyShort>
        {status.kind === "shared-with-changes" ? (
          <BodyShort size="small" textColor="subtle">
            Endret {formatProjectDate(project.updatedAt)}
          </BodyShort>
        ) : null}
      </div>
    </>
  );
}

/*
 * Templates teach the supported analysis shapes without exposing field IDs
 * or transport details in the creation flow.
 */
type SurveyTemplateId = NonNullable<SurveyDocumentV1["type"]>;

export const surveyTemplates: Record<
  SurveyTemplateId,
  { label: string; description: string; create: () => SurveyDocumentV1 }
> = {
  custom: {
    label: "Lage egne spørsmål",
    description:
      "Dashboardet oppsummerer svarene for hvert spørsmål dere legger til.",
    create: () => ({
      authoringSchemaVersion: 1,
      type: "custom",
      pages: [
        {
          id: "sporsmal",
          questions: [
            {
              id: "sporsmal",
              type: "text",
              prompt: "",
              required: true,
              maxLength: 1000,
              minRows: 4,
            },
          ],
        },
      ],
    }),
  },
  rating: {
    label: "Få en vurdering av tjenesten",
    description:
      "Start med en vurdering og en valgfri kommentar. Følg vurderingen over tid.",
    create: () => ({
      authoringSchemaVersion: 1,
      type: "rating",
      pages: [
        {
          id: "opplevelse",
          questions: [
            {
              id: "rating",
              type: "rating",
              prompt: "Hvordan opplevde du tjenesten?",
              required: true,
            },
            {
              id: "kommentar",
              type: "text",
              prompt: "Hva kan vi gjøre bedre?",
              required: false,
              maxLength: 1000,
              minRows: 4,
              visibleIf: { questionId: "rating", operator: "EXISTS" },
            },
          ],
        },
      ],
    }),
  },
  discovery: {
    label: "Finne ut hva brukerne kom for å gjøre",
    description:
      "Brukeren beskriver oppgaven med egne ord og svarer på om det gikk. For å bruke rapporten må dere beholde begge spørsmålene.",
    create: () => createDiscoverySurveyDocument(),
  },
  topTasks: {
    label: "Se hvor mange som lykkes med hver oppgave",
    description:
      "Brukeren velger en oppgave fra listen deres og svarer på om det gikk. For å bruke rapporten må dere beholde begge spørsmålene.",
    create: () =>
      createTopTasksSurveyDocument({
        tasks: [
          {
            value: SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE,
            label: SURVEY_TEMPLATE_PLACEHOLDER_LABELS[0],
          },
        ],
        includeOtherTask: true,
      }),
  },
  taskPriority: {
    label: "Finne ut hvilke oppgaver brukerne prioriterer",
    description:
      "Brukerne stemmer på oppgaver fra listen deres. For å bruke rapporten må dere beholde prioriteringsspørsmålet.",
    create: () =>
      createTaskPrioritySurveyDocument({
        tasks: [
          {
            value: `${SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE}-1`,
            label: SURVEY_TEMPLATE_PLACEHOLDER_LABELS[1],
          },
          {
            value: `${SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE}-2`,
            label: SURVEY_TEMPLATE_PLACEHOLDER_LABELS[2],
          },
        ],
      }),
  },
};

export const Route = createFileRoute("/surveyverksted/")({
  validateSearch: searchSchema,
  component: SurveyWorkshopIndex,
});

function SurveyWorkshopIndex() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [surveyId, setSurveyId] = useState("");
  const [surveyIdTouched, setSurveyIdTouched] = useState(false);
  const [templateId, setTemplateId] = useState<SurveyTemplateId | null>(null);
  const [attemptedCreate, setAttemptedCreate] = useState(false);
  const firstRadio = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const idInput = useRef<HTMLInputElement>(null);

  const teamsQuery = useQuery({
    queryKey: ["teams"],
    queryFn: () => fetchTeamsServerFn(),
  });
  const accessQuery = useQuery({
    queryKey: ["survey-authoring-access"],
    queryFn: () => fetchSurveyAuthoringAccessServerFn(),
    staleTime: Number.POSITIVE_INFINITY,
  });
  // Unknown access counts as writable: the server refuses demo writes anyway.
  const readOnly = accessQuery.data?.canSave === false;
  const availableTeams = useMemo(
    () => Object.keys(teamsQuery.data?.teams ?? {}).sort(),
    [teamsQuery.data],
  );
  const selectedTeam =
    search.team && availableTeams.includes(search.team)
      ? search.team
      : availableTeams[0];

  const projectsQuery = useQuery({
    queryKey: ["survey-authoring-projects", selectedTeam],
    queryFn: () => {
      if (!selectedTeam) throw new Error("No authorized team selected");
      return fetchSurveyAuthoringProjectsServerFn({
        data: { team: selectedTeam },
      });
    },
    enabled: Boolean(selectedTeam),
  });

  const createMutation = useMutation({
    mutationFn: (chosenTemplate: SurveyTemplateId) => {
      if (!selectedTeam) throw new Error("No authorized team selected");
      return createSurveyAuthoringProjectServerFn({
        data: {
          team: selectedTeam,
          name,
          surveyId,
          document: surveyTemplates[chosenTemplate].create(),
          // A new survey starts as the floating panel. The author chooses
          // where it is shown at the preview in the editor.
          presentation: FLOATING_PANEL_PRESENTATION,
        },
      });
    },
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({
        queryKey: ["survey-authoring-projects", project.team],
      });
      await navigate({
        to: "/surveyverksted/$projectId",
        params: { projectId: project.id },
        search: { team: project.team },
      });
    },
  });

  function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || !selectedTeam || createMutation.isPending) return;

    if (!templateId || !name.trim() || !surveyId.trim()) {
      // Render the errors before moving focus so the control is announced with its description.
      flushSync(() => setAttemptedCreate(true));
      if (!templateId) firstRadio.current?.focus();
      else if (!name.trim()) nameInput.current?.focus();
      else idInput.current?.focus();
      return;
    }
    createMutation.mutate(templateId);
  }

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const projectsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  // Set on successful deletion: the dialog's close event runs AFTER the
  // native focus restore (whose target is gone with the card), so the
  // replacement focus must be applied there, not in onSuccess.
  const focusListAfterCloseRef = useRef(false);
  const deleteMutation = useMutation({
    mutationFn: async (projectId: string) => {
      if (!selectedTeam) throw new Error("No authorized team selected");
      try {
        await deleteSurveyAuthoringProjectServerFn({
          data: { team: selectedTeam, projectId },
        });
      } catch (error) {
        // A concurrent delete already reached the desired end state —
        // converge instead of offering an impossible retry.
        const alreadyGone =
          error instanceof Error &&
          error.message.includes("Survey project not found");
        if (!alreadyGone) throw error;
      }
    },
    onSuccess: async (_result, projectId) => {
      // Evict everything scoped to the project so stale caches can never
      // reopen a deleted draft or revision in this tab.
      queryClient.removeQueries({
        queryKey: ["survey-authoring-project", selectedTeam, projectId],
      });
      queryClient.removeQueries({
        queryKey: ["survey-authoring-revisions", selectedTeam, projectId],
      });
      queryClient.removeQueries({
        predicate: (query) =>
          query.queryKey[0] === "survey-authoring-revision" &&
          (query.state.data as SurveyAuthoringRevisionDetail | undefined)
            ?.revision.projectId === projectId,
      });
      await queryClient.invalidateQueries({
        queryKey: ["survey-authoring-projects", selectedTeam],
      });
      focusListAfterCloseRef.current = true;
      setDeleteTarget(null);
    },
  });

  return (
    <Box
      as="main"
      paddingInline={{ xs: "space-12", sm: "space-16" }}
      paddingBlock="space-24"
      className="main-container"
    >
      <VStack gap="space-20">
        <div className={styles.masthead}>
          <VStack gap="space-4">
            <Heading size="large" level="1">
              Surveyverksted
            </Heading>
            <BodyShort textColor="subtle">
              {readOnly
                ? "Utforsk oppsettene og prøv en survey i demoen."
                : "Utkastet lagres for teamet. Når det er klart, kan dere dele det med en utvikler."}
            </BodyShort>
          </VStack>
          {selectedTeam && (
            <Select
              label="Team"
              size="small"
              value={selectedTeam}
              onChange={(event) =>
                navigate({
                  search: { team: event.target.value },
                  replace: true,
                })
              }
            >
              {availableTeams.map((team) => (
                <option key={team} value={team}>
                  {team}
                </option>
              ))}
            </Select>
          )}
        </div>

        {teamsQuery.isPending ? (
          <HStack gap="space-8" align="center">
            <Loader size="small" title="Henter team" />
            <BodyShort>Henter team …</BodyShort>
          </HStack>
        ) : teamsQuery.isError || availableTeams.length === 0 ? (
          <Alert variant="error">
            Fant ingen team du kan opprette utkast for.
          </Alert>
        ) : (
          <div className={styles.workshopGrid}>
            <Box
              background="raised"
              borderRadius="12"
              borderWidth="1"
              borderColor="neutral-subtle"
              padding={{ xs: "space-16", md: "space-24" }}
            >
              <form noValidate onSubmit={createDraft}>
                <VStack gap="space-16">
                  <Heading size="medium" level="2">
                    Start et utkast
                  </Heading>
                  <RadioGroup
                    legend="Hvilket oppsett vil dere starte med?"
                    description="Valget bestemmer hvilke spørsmål dere starter med og hvilken rapport dere får i dashboardet."
                    value={templateId}
                    onChange={setTemplateId}
                    aria-required={!readOnly}
                    error={
                      attemptedCreate &&
                      !templateId &&
                      "Velg et oppsett for å opprette utkastet."
                    }
                  >
                    {(Object.keys(surveyTemplates) as SurveyTemplateId[]).map(
                      (id) => (
                        <Radio
                          key={id}
                          value={id}
                          className={styles.setupChoice}
                          ref={id === "custom" ? firstRadio : undefined}
                          description={surveyTemplates[id].description}
                        >
                          <strong>{surveyTemplates[id].label}</strong>{" "}
                          <BodyShort as="span" size="small" textColor="subtle">
                            · {surveyReportName(id)}
                          </BodyShort>
                        </Radio>
                      ),
                    )}
                  </RadioGroup>
                  {readOnly ? (
                    <DemoReadOnlyNotice />
                  ) : (
                    <>
                      <TextField
                        label="Navn på utkastet"
                        ref={nameInput}
                        aria-required="true"
                        error={
                          attemptedCreate &&
                          !name.trim() &&
                          "Gi utkastet et navn."
                        }
                        value={name}
                        maxLength={120}
                        onChange={(event) => {
                          setName(event.target.value);
                          if (!surveyIdTouched) {
                            setSurveyId(suggestSurveyId(event.target.value));
                          }
                        }}
                        placeholder="For eksempel: Kvitteringsside høst 2026"
                      />
                      <TextField
                        label="Foreslått survey-ID"
                        ref={idInput}
                        aria-required="true"
                        error={
                          attemptedCreate &&
                          !surveyId.trim() &&
                          "Skriv en survey-ID."
                        }
                        description="Identiteten utvikleren senere tar stilling til i kode. Foreslås fra navnet."
                        value={surveyId}
                        maxLength={200}
                        onChange={(event) => {
                          setSurveyIdTouched(true);
                          setSurveyId(event.target.value);
                        }}
                        placeholder="min-app-kvittering-v1"
                      />
                      {surveyId.trim() &&
                      projectsQuery.data?.some(
                        (project) => project.surveyId === surveyId.trim(),
                      ) ? (
                        <Alert variant="warning" size="small">
                          En annen survey i teamet bruker allerede denne
                          survey-ID-en.
                        </Alert>
                      ) : null}
                      {createMutation.isError ? (
                        isPublicDemoReadOnlyError(createMutation.error) ? (
                          <DemoReadOnlyNotice />
                        ) : (
                          <Alert variant="error">
                            Utkastet kunne ikke opprettes. Prøv igjen.
                          </Alert>
                        )
                      ) : null}
                      <Button type="submit" loading={createMutation.isPending}>
                        Opprett utkast
                      </Button>
                    </>
                  )}
                </VStack>
              </form>
            </Box>

            <VStack gap="space-16">
              <HStack justify="space-between" align="end" gap="space-8">
                <div>
                  <Heading
                    size="medium"
                    level="2"
                    ref={projectsHeadingRef}
                    tabIndex={-1}
                  >
                    Teamets surveys
                  </Heading>
                  <BodyShort textColor="subtle">{selectedTeam}</BodyShort>
                </div>
                <Tag variant="neutral" size="small">
                  {projectsQuery.data?.length ?? 0}{" "}
                  {projectsQuery.data?.length === 1 ? "survey" : "surveys"}
                </Tag>
              </HStack>

              {projectsQuery.isPending ? (
                <Box padding="space-24" className={styles.emptyState}>
                  <Loader title="Henter surveys" />
                </Box>
              ) : projectsQuery.isError ? (
                <Alert variant="error">Surveyene kunne ikke hentes.</Alert>
              ) : projectsQuery.data?.length ? (
                <VStack gap="space-8" as="ul" className={styles.projectList}>
                  {projectsQuery.data.map((project) => {
                    const status = projectStatus(project);
                    // One row per survey: a shared survey opens on the
                    // stable version the developer has; the draft stays a
                    // click away in the menu and on the version page.
                    const primaryLink =
                      status.kind === "draft" ? (
                        <Link
                          to="/surveyverksted/$projectId"
                          params={{ projectId: project.id }}
                          search={{ team: selectedTeam }}
                          className={styles.projectLink}
                        >
                          <ProjectCardBody project={project} status={status} />
                        </Link>
                      ) : (
                        <Link
                          to="/surveyverksted/revisions/$revisionId"
                          params={{ revisionId: status.revision.id }}
                          search={{ team: selectedTeam }}
                          className={styles.projectLink}
                        >
                          <ProjectCardBody project={project} status={status} />
                        </Link>
                      );
                    return (
                      <li key={project.id} className={styles.projectItem}>
                        {primaryLink}
                        <ActionMenu>
                          <ActionMenu.Trigger>
                            <Button
                              type="button"
                              variant="tertiary-neutral"
                              size="small"
                              className={styles.projectMenu}
                              icon={<MenuElipsisVerticalIcon aria-hidden />}
                              aria-label={`Handlinger for ${project.name} (${project.surveyId})`}
                            />
                          </ActionMenu.Trigger>
                          <ActionMenu.Content align="end">
                            {status.kind !== "draft" ? (
                              <ActionMenu.Item
                                icon={<PencilIcon aria-hidden />}
                                onSelect={() =>
                                  navigate({
                                    to: "/surveyverksted/$projectId",
                                    params: { projectId: project.id },
                                    search: { team: selectedTeam },
                                  })
                                }
                              >
                                Rediger utkastet
                              </ActionMenu.Item>
                            ) : null}
                            <ActionMenu.Item
                              variant="danger"
                              icon={<TrashIcon aria-hidden />}
                              onSelect={() => {
                                deleteMutation.reset();
                                setDeleteTarget({
                                  id: project.id,
                                  name: project.name,
                                });
                              }}
                            >
                              Slett survey
                            </ActionMenu.Item>
                          </ActionMenu.Content>
                        </ActionMenu>
                      </li>
                    );
                  })}
                </VStack>
              ) : (
                <Box
                  padding={{ xs: "space-24", md: "space-32" }}
                  className={styles.emptyState}
                >
                  <Heading size="small" level="3" spacing>
                    Ingen surveys ennå
                  </Heading>
                  <BodyShort textColor="subtle">
                    {readOnly
                      ? "Demoen har ingen utkast. Teamets surveyer vises her i Lumi-dashboardet."
                      : "Start den første til venstre. Den blir tilgjengelig for teamet også neste gang dere fortsetter."}
                  </BodyShort>
                </Box>
              )}
            </VStack>
          </div>
        )}
      </VStack>
      <DeleteDraftDialog
        name={deleteTarget?.name ?? null}
        isPending={deleteMutation.isPending}
        showError={deleteMutation.isError}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        onClose={() => {
          if (deleteMutation.isPending) return;
          setDeleteTarget(null);
          if (focusListAfterCloseRef.current) {
            focusListAfterCloseRef.current = false;
            projectsHeadingRef.current?.focus();
          }
        }}
      />
    </Box>
  );
}
