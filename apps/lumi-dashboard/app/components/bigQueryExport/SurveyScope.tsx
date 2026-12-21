import {
  BodyShort,
  Box,
  Button,
  Checkbox,
  HGrid,
  HStack,
  InlineMessage,
  Radio,
  RadioGroup,
  ReadMore,
  Search,
  Tag,
  VStack,
} from "@navikt/ds-react";
import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { fetchSurveysByAppServerFn } from "~/server/actions/fetchSurveys";
import {
  type BigQuerySurvey,
  BigQuerySurveySchema,
  MAX_SELECTED_SURVEYS,
  surveyKey,
} from "~/types/bigQueryExport";

export function useTeamSurveys(team: string, enabled = true) {
  const query = useQuery({
    queryKey: ["surveysByApp", { team }],
    queryFn: () => fetchSurveysByAppServerFn({ data: { team } }),
    staleTime: 60_000,
    enabled,
  });
  const surveys = Object.entries(query.data ?? {}).flatMap(([app, ids]) =>
    ids.map((surveyId) => ({ app, surveyId })),
  );
  return { query, surveys };
}

function uniqueSurveys(list: BigQuerySurvey[]) {
  return Array.from(
    new Map(list.map((item) => [surveyKey(item), item])).values(),
  );
}

export function countLabel(count: number) {
  return count === 1 ? "1 survey" : `${count} surveyer`;
}

export function SurveySummary({
  team,
  selected,
  freeTextSurveys,
}: {
  team: string;
  selected: BigQuerySurvey[] | null;
  freeTextSurveys: BigQuerySurvey[];
}) {
  const { surveys } = useTeamSurveys(team, !selected);
  const withText = new Set(freeTextSurveys.map(surveyKey));
  const list = selected ?? uniqueSurveys([...surveys, ...freeTextSurveys]);
  if (!list.length) return <>Alle, også nye og arkiverte</>;
  return (
    <ReadMore
      size="small"
      header={
        selected
          ? `${countLabel(selected.length)} valgt`
          : "Alle, også nye og arkiverte"
      }
    >
      {!selected && surveys.length > 0 && (
        <BodyShort size="small">
          Lumi har registrert svar fra {countLabel(surveys.length)}.
        </BodyShort>
      )}
      <ul style={{ overflowWrap: "anywhere" }}>
        {list.map((survey) => (
          <li key={surveyKey(survey)}>
            {survey.app} / {survey.surveyId}{" "}
            {withText.has(surveyKey(survey)) && (
              <Tag size="xsmall" variant="outline" data-color="info">
                Fritekst
              </Tag>
            )}
          </li>
        ))}
      </ul>
    </ReadMore>
  );
}

export function SurveyScope({
  team,
  editing,
  disabled,
  initial,
  selected,
  eligible,
  freeTextSurveys,
  onFreeTextChange,
  onChange,
}: {
  team: string;
  editing: boolean;
  disabled: boolean;
  initial: BigQuerySurvey[] | null;
  selected: BigQuerySurvey[] | null;
  eligible: BigQuerySurvey[];
  freeTextSurveys: BigQuerySurvey[];
  onFreeTextChange: (surveys: BigQuerySurvey[]) => void;
  onChange: (surveys: BigQuerySurvey[] | null) => void;
}) {
  const { query, surveys } = useTeamSurveys(team);
  const [filter, setFilter] = useState("");
  const textInfo = useId();
  const previous = useRef<BigQuerySurvey[] | null>(null);
  const available = surveys.filter(
    (item) => BigQuerySurveySchema.safeParse(item).success,
  );
  const known = new Set(available.map(surveyKey));
  const eligibleKeys = new Set(eligible.map(surveyKey));
  const textKeys = new Set(
    freeTextSurveys.map(surveyKey).filter((key) => eligibleKeys.has(key)),
  );
  // In all mode only the free-text choices need an explicit opt-in.
  // In selected mode keep saved pairs even if the last response has expired.
  const all = uniqueSurveys([...available, ...eligible]);
  const choices = selected
    ? uniqueSurveys([...all, ...(initial ?? []), ...selected])
    : eligible;
  const showTextOptions = selected
    ? selected.some((item) => eligibleKeys.has(surveyKey(item)))
    : eligible.length > 0;
  const showFilter = choices.length > 10;
  const term = showFilter ? filter.trim().toLowerCase() : "";
  const checked = new Set(selected?.map(surveyKey));
  let hidden = 0;
  let hiddenText = 0;
  const groups = new Map<string, BigQuerySurvey[]>();
  for (const item of choices) {
    if (
      term &&
      !item.app.toLowerCase().includes(term) &&
      !item.surveyId.toLowerCase().includes(term)
    ) {
      if (checked.has(surveyKey(item))) hidden++;
      if (textKeys.has(surveyKey(item))) hiddenText++;
      continue;
    }
    const group = groups.get(item.app);
    if (group) group.push(item);
    else groups.set(item.app, [item]);
  }
  const toggleText = (item: BigQuerySurvey, include: boolean) => {
    onFreeTextChange(
      include
        ? [...freeTextSurveys, item]
        : freeTextSurveys.filter(
            (survey) => surveyKey(survey) !== surveyKey(item),
          ),
    );
  };
  const toggle = (items: BigQuerySurvey[], include: boolean) => {
    if (!selected) return;
    const keys = new Set(items.map(surveyKey));
    const others = selected.filter((item) => !keys.has(surveyKey(item)));
    onChange(include ? [...others, ...items] : others);
  };

  const textNotice = showTextOptions && (
    <Box background="neutral-soft" borderRadius="8" padding="space-12">
      <BodyShort size="small" id={textInfo}>
        Fritekst følger bare med når du krysser av for det på en survey. Alle
        med tilgang til svarverdier kan lese teksten.
      </BodyShort>
    </Box>
  );

  const surveyOptions = (
    <>
      {!selected && textNotice}
      {showFilter && (
        <Search
          size="small"
          variant="simple"
          label="Filtrer på app eller survey-ID"
          hideLabel={false}
          value={filter}
          onChange={setFilter}
          disabled={disabled}
        />
      )}
      {term && groups.size === 0 && (
        <BodyShort size="small" role="status">
          Ingen treff. Prøv et annet søk.
        </BodyShort>
      )}
      {Array.from(groups, ([app, items]) => {
        const count = items.filter((item) =>
          checked.has(surveyKey(item)),
        ).length;
        return (
          <Box
            key={app}
            borderColor="neutral-subtle"
            borderWidth="1"
            borderRadius="8"
            padding="space-12"
            style={{ overflowWrap: "anywhere" }}
          >
            <VStack role="group" aria-label={app}>
              {selected && items.length > 1 ? (
                <Checkbox
                  size="small"
                  checked={count === items.length}
                  indeterminate={count > 0 && count < items.length}
                  disabled={disabled}
                  onChange={() => toggle(items, count !== items.length)}
                >
                  <strong>
                    {term ? "Alle treff i" : "Alle i"} {app}
                  </strong>{" "}
                  ({items.length})
                </Checkbox>
              ) : (
                <BodyShort size="small" weight="semibold">
                  {app}
                </BodyShort>
              )}
              <Box
                paddingInline={
                  selected && items.length > 1 ? "space-24 space-0" : undefined
                }
              >
                {items.map((item) => {
                  const key = surveyKey(item);
                  const included = selected === null || checked.has(key);
                  return (
                    <HGrid
                      key={key}
                      columns={{
                        xs: 1,
                        md: selected ? "minmax(0, 1fr) auto" : 1,
                      }}
                      align="start"
                      gap={{ xs: "space-0", md: "space-12" }}
                    >
                      {selected && (
                        <Checkbox
                          size="small"
                          checked={included}
                          disabled={disabled}
                          onChange={(event) =>
                            toggle([item], event.target.checked)
                          }
                          description={
                            query.isSuccess &&
                            !known.has(key) &&
                            !eligibleKeys.has(key)
                              ? "Ingen registrerte svar nå"
                              : undefined
                          }
                        >
                          {item.surveyId}
                        </Checkbox>
                      )}
                      {included && eligibleKeys.has(key) && (
                        <Box
                          paddingInline={
                            selected
                              ? { xs: "space-24 space-0", md: "space-0" }
                              : undefined
                          }
                        >
                          <Checkbox
                            size="small"
                            aria-label={`Ta med fritekst fra ${item.surveyId} i ${app}`}
                            aria-describedby={textInfo}
                            checked={textKeys.has(key)}
                            disabled={disabled}
                            onChange={(event) =>
                              toggleText(item, event.target.checked)
                            }
                          >
                            {selected
                              ? "Ta med fritekst"
                              : `Ta med fritekst fra ${item.surveyId}`}
                          </Checkbox>
                        </Box>
                      )}
                    </HGrid>
                  );
                })}
              </Box>
            </VStack>
          </Box>
        );
      })}
    </>
  );

  return (
    <VStack gap="space-8">
      <RadioGroup
        legend="Hvilke surveyer vil du eksportere?"
        size="small"
        disabled={disabled}
        value={selected ? "selected" : "all"}
        onChange={(mode) => {
          setFilter("");
          if (mode === "all") {
            previous.current = selected;
            onChange(null);
          } else {
            onChange(
              previous.current ??
                initial ??
                (editing && all.length <= MAX_SELECTED_SURVEYS
                  ? all
                  : freeTextSurveys),
            );
          }
        }}
      >
        <HStack gap="space-16" wrap>
          <Radio value="all">Alle teamets surveyer</Radio>
          <Radio value="selected">Velg surveyer</Radio>
        </HStack>
      </RadioGroup>
      {selected ? (
        <>
          <BodyShort size="small">
            Bare avkryssede surveyer blir med, også om de arkiveres. Nye
            surveyer må velges her.
          </BodyShort>
          {query.isPending && (
            <BodyShort size="small">Henter surveyer …</BodyShort>
          )}
          {query.isError && (
            <HStack gap="space-8" align="center" wrap>
              <InlineMessage status="warning" size="small">
                Lumi fikk ikke hentet surveyene. Utvalget er beholdt.
              </InlineMessage>
              <Button
                size="xsmall"
                type="button"
                variant="secondary"
                loading={query.isFetching}
                onClick={() => void query.refetch()}
              >
                Hent surveyene på nytt
              </Button>
            </HStack>
          )}
          {query.isSuccess && !all.length && (
            <BodyShort size="small">
              Teamet har ingen registrerte svar ennå.
            </BodyShort>
          )}
          {available.length < surveys.length && (
            <InlineMessage status="warning" size="small">
              Enkelte surveyer har ugyldig appnavn eller ID og kan ikke velges
              enkeltvis.
            </InlineMessage>
          )}
        </>
      ) : (
        <BodyShort size="small">
          Nye og arkiverte surveyer blir med.
          {!!surveys.length &&
            ` Lumi har registrert svar fra ${countLabel(surveys.length)}.`}
        </BodyShort>
      )}
      {selected
        ? surveyOptions
        : showTextOptions && (
            <ReadMore
              header="Velg fritekst per survey (valgfritt)"
              size="small"
              defaultOpen={textKeys.size > 0}
            >
              <VStack gap="space-8">{surveyOptions}</VStack>
            </ReadMore>
          )}
      {selected && (
        <>
          {textNotice}
          <div aria-live="polite">
            {selected.length === 0 ? (
              <InlineMessage status="info" size="small">
                Velg minst én survey.
                {editing && " Bruk «Stopp eksporten» for å stoppe alle."}
              </InlineMessage>
            ) : selected.length > MAX_SELECTED_SURVEYS ? (
              <InlineMessage status="error" size="small">
                Du kan velge opptil {MAX_SELECTED_SURVEYS} surveyer. Fjern{" "}
                {selected.length - MAX_SELECTED_SURVEYS} for å lagre.
              </InlineMessage>
            ) : (
              <BodyShort size="small" weight="semibold">
                {countLabel(selected.length)} valgt
                {hidden > 0 && ` · ${hidden} skjult av filteret`}
              </BodyShort>
            )}
          </div>
          {editing && (
            <BodyShort size="small">
              Svar fra surveyer du fjerner, forsvinner fra BigQuery ved neste
              vellykkede oppdatering.
            </BodyShort>
          )}
        </>
      )}
      {textKeys.size > 0 && (
        <BodyShort size="small" weight="semibold" aria-live="polite">
          Fritekst fra {countLabel(textKeys.size)}
          {hiddenText > 0 && ` · ${hiddenText} skjult av filteret`}
        </BodyShort>
      )}
    </VStack>
  );
}
