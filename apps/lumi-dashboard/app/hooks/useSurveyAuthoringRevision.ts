import { skipToken, useQuery } from "@tanstack/react-query";
import { fetchSurveyAuthoringRevisionServerFn } from "~/server/actions";
import { withPresentation } from "~/types/surveyAuthoring";

export function useSurveyAuthoringRevision(
  team: string,
  revisionId: string | undefined,
) {
  return useQuery({
    queryKey: ["survey-authoring-revision", team, revisionId],
    queryFn: revisionId
      ? async () => {
          const { revision, previousRevision } =
            await fetchSurveyAuthoringRevisionServerFn({
              data: { team, revisionId },
            });
          return {
            revision: withPresentation(revision),
            previousRevision: previousRevision
              ? withPresentation(previousRevision)
              : null,
          };
        }
      : skipToken,
  });
}
