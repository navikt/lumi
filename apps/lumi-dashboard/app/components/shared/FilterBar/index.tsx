import { XMarkIcon } from "@navikt/aksel-icons";
import {
  Alert,
  BodyShort,
  Box,
  Button,
  Hide,
  HStack,
  Select,
  Show,
  Switch,
  TextField,
  Tooltip,
  VStack,
} from "@navikt/ds-react";
import dayjs from "dayjs";
import { type ReactNode, useCallback, useEffect } from "react";
import {
  focusPeriodTrigger,
  PeriodSelector,
} from "~/components/dashboard/PeriodSelector";
import { DataFetchBoundary } from "~/components/shared/DataFetchBoundary";
import { getSurveyFeatures } from "~/config/surveyConfig";
import { useActiveFilters } from "~/hooks/useActiveFilters";
import { useCachedFilterBootstrap } from "~/hooks/useFilterBootstrap";
import { useOsloToday } from "~/hooks/useOsloToday";
import { type SearchParams, useSearchParams } from "~/hooks/useSearchParams";
import { useStats } from "~/hooks/useStats";
import {
  databaseUnavailableDescription,
  getTeamAccessError,
} from "~/hooks/useTeamAccessDenied";
import { useThemes } from "~/hooks/useThemes";
import {
  fixedPeriodSearch,
  getSurveyPeriodMetadata,
  isSinceFirst,
  resolveDashboardPeriod,
} from "~/utils/dashboardPeriod";
import { surveyFilterChanges } from "~/utils/dashboardSurveyFilters";
import { getFilterLabels } from "~/utils/filterLabels";
import {
  getVisibleApps,
  isSurveyArchived,
  partitionSurveyOptions,
} from "~/utils/surveyArchiveUtils";
import { AccessError } from "./AccessError";
import styles from "./FilterBar.module.css";
import { FilterMenu } from "./FilterMenu";
import { Skeleton as FilterBarSkeleton } from "./Skeleton";
import { useDebouncedSearchQuery } from "./useDebouncedSearchQuery";

interface FilterBarProps {
  periodControl?: ReactNode;
  showDetails?: boolean;
  filterResetVersion?: number;
}

export function FilterBar({
  periodControl = null,
  showDetails = false,
  filterResetVersion = 0,
}: FilterBarProps) {
  const { params } = useSearchParams();
  const bootstrapQuery = useCachedFilterBootstrap();
  const statsQuery = useStats();

  // Login and team access errors get the API's explanation instead of the
  // generic alert. The pages then hide their own errors.
  const accessError = getTeamAccessError(bootstrapQuery.error);
  if (accessError) {
    return (
      <AccessError
        error={accessError}
        team={params.team}
        query={bootstrapQuery}
      />
    );
  }

  // Stats failures must not hide the controls users need to narrow the query.
  // Bootstrap failures still hide the controls because their options are unknown.
  return (
    <DataFetchBoundary
      title="Kunne ikke hente filtre"
      description={databaseUnavailableDescription(bootstrapQuery.error)}
      queries={[bootstrapQuery]}
    >
      <FilterBarContent
        periodControl={periodControl}
        showDetails={showDetails}
        filterResetVersion={filterResetVersion}
        bootstrapQuery={bootstrapQuery}
        statsQuery={statsQuery}
      />
    </DataFetchBoundary>
  );
}

function FilterBarContent({
  periodControl,
  showDetails,
  filterResetVersion,
  bootstrapQuery,
  statsQuery,
}: Required<FilterBarProps> & {
  bootstrapQuery: ReturnType<typeof useCachedFilterBootstrap>;
  statsQuery: ReturnType<typeof useStats>;
}) {
  const { params, setParams } = useSearchParams();
  const { data: bootstrap, isPending: isPendingBootstrap } = bootstrapQuery;
  const { data: stats, isPending: isPendingStats } = statsQuery;
  const { themes } = useThemes();
  const commitSearchQuery = useCallback(
    (query: string) =>
      setParams({
        query: query || undefined,
        phrase: undefined,
        page: "1",
      }),
    [setParams],
  );
  const { queryDraft, updateQueryDraft, clearQueryDraft } =
    useDebouncedSearchQuery({
      query: params.query,
      resetVersion: filterResetVersion,
      onCommit: commitSearchQuery,
    });

  const features = getSurveyFeatures({
    surveyId: params.surveyId,
    stats,
    hasTags: Boolean(bootstrap?.tags.length),
    query: queryDraft,
    lowRating: params.lowRating,
  });
  const menuFeatures = showDetails
    ? features
    : { ...features, showRatingFilter: false, showTagsFilter: false };
  const { themeLabel } = getFilterLabels({
    params,
    stats,
    themes,
  });
  const currentPeriod = resolveDashboardPeriod({
    dateMode: params.dateMode,
    fromDate: params.fromDate,
    toDate: params.toDate,
  });
  const rollingAutomaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
  const { hasActiveFilters, resetFilters } = useActiveFilters();

  const handleReset = () => {
    clearQueryDraft();
    resetFilters();
  };

  const selectedTags = params.tag
    ? params.tag
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    : [];

  const availableTeams = bootstrap?.availableTeams ?? [];
  const selectedTeam = params.team ?? bootstrap?.selectedTeam;

  const surveysByApp = bootstrap?.surveysByApp ?? {};
  const allTags = bootstrap?.tags ?? [];
  const showArchived = params.showArchived === "true";

  // «Fra første svar» ends today, also when the page stays open past
  // midnight. The page number stays. The end only moves forward: the clock
  // here can be up to a minute behind the one that set it.
  const today = useOsloToday();
  const sinceFirst = isSinceFirst(params);
  useEffect(() => {
    if (sinceFirst && (!params.toDate || params.toDate < today)) {
      void setParams({ toDate: today });
    }
  }, [params.toDate, setParams, sinceFirst, today]);

  const allAvailableSurveys = Array.from(
    new Set(Object.values(surveysByApp).flat()),
  );
  const archivedSurveyCount = allAvailableSurveys.filter((surveyId) =>
    isSurveyArchived(surveyId, bootstrap?.surveyMeta),
  ).length;
  const visibleApps = bootstrap ? getVisibleApps(bootstrap, showArchived) : [];
  const apps = ["alle", ...visibleApps];

  const getAvailableSurveys = (): string[] => {
    if (!surveysByApp || Object.keys(surveysByApp).length === 0) return [];

    if (params.app) {
      return surveysByApp[params.app] || [];
    }

    const allSurveys = new Set<string>();
    for (const surveys of Object.values(surveysByApp)) {
      for (const survey of surveys) {
        allSurveys.add(survey);
      }
    }
    return Array.from(allSurveys);
  };

  const availableSurveys = getAvailableSurveys();
  const { active: activeSurveys, archived: archivedSurveys } =
    partitionSurveyOptions({
      availableSurveys,
      surveyMeta: bootstrap?.surveyMeta,
      showArchived,
    });

  // Grouped options when archived surveys are visible, flat list otherwise
  const surveyOptions =
    archivedSurveys.length > 0 ? (
      <>
        <option value="alle">Alle surveys</option>
        {activeSurveys.length > 0 && (
          <optgroup label="Aktive">
            {activeSurveys.map((survey) => (
              <option key={survey} value={survey}>
                {survey}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Arkiverte">
          {archivedSurveys.map((survey) => (
            <option key={survey} value={survey}>
              {survey}
            </option>
          ))}
        </optgroup>
      </>
    ) : (
      <>
        <option value="alle">Alle surveys</option>
        {activeSurveys.map((survey) => (
          <option key={survey} value={survey}>
            {survey}
          </option>
        ))}
      </>
    );

  // Keep focus on the control by including any survey correction in the same navigation.
  const setSelection = (changes: Partial<SearchParams>) => {
    const correction =
      bootstrap && surveyFilterChanges({ ...params, ...changes }, bootstrap);
    return setParams({ ...changes, ...correction });
  };

  const archiveToggle =
    archivedSurveyCount > 0 ? (
      <Switch
        size="small"
        checked={showArchived}
        onChange={(event) =>
          setSelection({
            showArchived: event.target.checked ? "true" : undefined,
          })
        }
      >
        Arkiverte ({archivedSurveyCount})
      </Switch>
    ) : null;

  const handleAppChange = (newApp: string | undefined) => {
    const shouldClearSurvey =
      params.surveyId &&
      surveysByApp &&
      newApp &&
      surveysByApp[newApp] &&
      !surveysByApp[newApp].includes(params.surveyId);

    setSelection({
      app: newApp,
      page: "1",
      // phrase, choice and rating are field-bound (belong to a specific survey
      // in a specific app) — always clear on app change to avoid stale filters.
      phrase: undefined,
      choice: undefined,
      rating: undefined,
      ...(shouldClearSurvey && {
        surveyId: undefined,
        task: undefined,
        ...(currentPeriod.dateMode === "auto" && {
          dateMode: "auto" as const,
          fromDate: rollingAutomaticPeriod.fromDate,
          toDate: rollingAutomaticPeriod.toDate,
        }),
      }),
    });
  };

  const handleSurveyChange = (newSurveyId: string | undefined) => {
    const selectedSurveyMeta = newSurveyId
      ? getSurveyPeriodMetadata(bootstrap, newSurveyId, params.app)
      : undefined;
    const period = resolveDashboardPeriod({
      dateMode: params.dateMode,
      fromDate: params.fromDate,
      toDate: params.toDate,
      surveyMeta: selectedSurveyMeta,
    });

    // A task belongs to one Top Tasks survey.
    setParams({
      surveyId: newSurveyId,
      task: undefined,
      choice: undefined,
      rating: undefined,
      phrase: undefined,
      ...(period.dateMode === "auto" && {
        dateMode: "auto",
        fromDate: period.fromDate,
        toDate: period.toDate,
      }),
      page: "1",
    });
  };

  const selectedSurveyMeta = params.surveyId
    ? getSurveyPeriodMetadata(bootstrap, params.surveyId, params.app)
    : undefined;
  const selectedSurveyPeriod = resolveDashboardPeriod({
    dateMode: params.dateMode,
    fromDate: params.fromDate,
    toDate: params.toDate,
    surveyMeta: selectedSurveyMeta,
  });
  const handleTeamChange = (newTeam: string) => {
    clearQueryDraft();
    setParams({
      team: newTeam,
      fromDate: params.fromDate,
      toDate: params.toDate,
      ...(currentPeriod.dateMode === "auto" && {
        dateMode: "auto",
        fromDate: rollingAutomaticPeriod.fromDate,
        toDate: rollingAutomaticPeriod.toDate,
      }),
      app: undefined,
      surveyId: undefined,
      query: undefined,
      tag: undefined,
      deviceType: undefined,
      hasText: undefined,
      textResponse: undefined,
      lowRating: undefined,
      segment: undefined,
      task: undefined,
      theme: undefined,
      choice: undefined,
      rating: undefined,
      phrase: undefined,
      page: undefined,
      size: undefined,
    });
  };

  const showFullSurveyPeriod = async () => {
    const period = selectedSurveyPeriod.surveyPeriod;
    if (!period) return;
    const origin = document.activeElement;
    await setParams(fixedPeriodSearch(period.fromDate, period.toDate));
    // The new period removes the alert and its button.
    window.requestAnimationFrame(() => focusPeriodTrigger(origin));
  };

  const isPending = isPendingBootstrap || isPendingStats;

  if (isPending) {
    return (
      <FilterBarSkeleton
        showDetails={showDetails}
        hasActiveFilters={hasActiveFilters}
      />
    );
  }

  return (
    <VStack gap="space-12" className={styles.root}>
      <Box
        padding={{ xs: "space-12", md: "space-16" }}
        background="raised"
        borderRadius="12"
        className={styles.card}
        borderColor="neutral-subtle"
        borderWidth="1"
      >
        <Show above="md">
          <HStack gap="space-12" align="end" justify="space-between" wrap>
            <HStack gap="space-12" align="end" wrap>
              {availableTeams.length > 1 && selectedTeam && (
                <Select
                  label="Team"
                  hideLabel
                  size="small"
                  value={selectedTeam}
                  onChange={(e) => handleTeamChange(e.target.value)}
                  className={styles.desktopTeamSelect}
                >
                  {availableTeams.map((team) => (
                    <option key={team} value={team}>
                      {team}
                    </option>
                  ))}
                </Select>
              )}

              <Select
                label="App"
                hideLabel
                size="small"
                value={params.app || "alle"}
                onChange={(e) =>
                  handleAppChange(
                    e.target.value === "alle" ? undefined : e.target.value,
                  )
                }
                className={styles.desktopAppSelect}
              >
                {apps.map((app) => (
                  <option key={app} value={app}>
                    {app === "alle" ? "Alle apper" : app}
                  </option>
                ))}
              </Select>

              <Select
                label="Survey"
                hideLabel
                size="small"
                value={params.surveyId || "alle"}
                onChange={(e) =>
                  handleSurveyChange(
                    e.target.value === "alle" ? undefined : e.target.value,
                  )
                }
                className={styles.desktopSurveySelect}
              >
                {surveyOptions}
              </Select>

              {showDetails && features.showTextFilter && (
                <TextField
                  label="Søk"
                  hideLabel
                  size="small"
                  value={queryDraft}
                  onChange={(e) => updateQueryDraft(e.target.value)}
                  placeholder="Søk i svartekst og tags"
                  className={styles.desktopSearch}
                />
              )}

              <FilterMenu
                params={params}
                setParams={setParams}
                features={menuFeatures}
                allTags={allTags}
                selectedTags={selectedTags}
                themeLabel={themeLabel}
              />
            </HStack>

            <HStack gap="space-8" align="end">
              {archiveToggle}
              {!periodControl && <PeriodSelector />}
              {hasActiveFilters && (
                <Tooltip
                  content="Nullstill alle filtre til standard (siste 30 dager)"
                  describesChild
                >
                  <Button
                    variant="tertiary"
                    size="small"
                    icon={<XMarkIcon aria-hidden />}
                    onClick={handleReset}
                    type="button"
                  >
                    Nullstill
                  </Button>
                </Tooltip>
              )}
            </HStack>
          </HStack>
        </Show>

        <Hide above="md">
          <VStack gap="space-8">
            <HStack gap="space-8" wrap>
              {availableTeams.length > 1 && selectedTeam && (
                <Select
                  label="Team"
                  hideLabel
                  size="small"
                  value={selectedTeam}
                  onChange={(e) => handleTeamChange(e.target.value)}
                  className={styles.mobileTeamSelect}
                >
                  {availableTeams.map((team) => (
                    <option key={team} value={team}>
                      {team}
                    </option>
                  ))}
                </Select>
              )}

              <Select
                label="App"
                hideLabel
                size="small"
                value={params.app || "alle"}
                onChange={(e) =>
                  handleAppChange(
                    e.target.value === "alle" ? undefined : e.target.value,
                  )
                }
                className={styles.mobileAppSelect}
              >
                {apps.map((app) => (
                  <option key={app} value={app}>
                    {app === "alle" ? "Alle apper" : app}
                  </option>
                ))}
              </Select>

              <Select
                label="Survey"
                hideLabel
                size="small"
                value={params.surveyId || "alle"}
                onChange={(e) =>
                  handleSurveyChange(
                    e.target.value === "alle" ? undefined : e.target.value,
                  )
                }
                className={styles.mobileSurveySelect}
              >
                {surveyOptions}
              </Select>
            </HStack>

            <HStack gap="space-8" justify="space-between" align="center">
              <HStack gap="space-8" align="center">
                {archiveToggle}
                {!periodControl && <PeriodSelector />}
                <FilterMenu
                  params={params}
                  setParams={setParams}
                  features={menuFeatures}
                  allTags={allTags}
                  selectedTags={selectedTags}
                  themeLabel={themeLabel}
                />
              </HStack>
              {hasActiveFilters && (
                <Button
                  variant="tertiary"
                  size="small"
                  icon={<XMarkIcon aria-hidden />}
                  onClick={handleReset}
                  type="button"
                  aria-label="Nullstill alle filtre til standard (siste 30 dager)"
                  title="Nullstill alle filtre til standard (siste 30 dager)"
                />
              )}
            </HStack>

            {showDetails && features.showTextFilter && (
              <TextField
                label="Søk"
                hideLabel
                size="small"
                value={queryDraft}
                onChange={(e) => updateQueryDraft(e.target.value)}
                placeholder="Søk i svartekst og tags"
                className={styles.mobileSearch}
              />
            )}
          </VStack>
        </Hide>
        {periodControl && (
          <Box
            marginBlock="space-16 space-0"
            paddingBlock="space-16 space-0"
            className={styles.periodRow}
          >
            {periodControl}
          </Box>
        )}
      </Box>

      {selectedSurveyPeriod.dateMode === "fixed" &&
        selectedSurveyPeriod.isOutsideSurveyPeriod &&
        selectedSurveyPeriod.surveyPeriod && (
          <Alert variant="info" size="small">
            <VStack gap="space-8" align="start">
              <BodyShort size="small">
                Surveyen har registrerte svar fra{" "}
                {dayjs(selectedSurveyPeriod.surveyPeriod.fromDate).format(
                  "DD.MM.YYYY",
                )}{" "}
                til{" "}
                {dayjs(selectedSurveyPeriod.surveyPeriod.toDate).format(
                  "DD.MM.YYYY",
                )}
                .
              </BodyShort>
              <Button
                type="button"
                variant="tertiary"
                size="small"
                onClick={() => void showFullSurveyPeriod()}
              >
                Vis hele svarperioden
              </Button>
            </VStack>
          </Alert>
        )}
    </VStack>
  );
}
