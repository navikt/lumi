import { createServerFn } from "@tanstack/react-start";
import { lumiApiFetch } from "~/server/lumiApiFetch";
import { authMiddleware } from "~/server/middleware/auth";
import { isPublicDemo, refuseWriteInPublicDemo } from "~/server/publicDemo";
import {
  type AuthContext,
  buildUrl,
  getHeaders,
  isMockMode,
  mockDelay,
} from "~/server/utils";
import type {
  SurveyAuthoringAccess,
  SurveyAuthoringProject,
  SurveyAuthoringProjectSummary,
  SurveyAuthoringRevision,
  SurveyAuthoringRevisionDetail,
  SurveyAuthoringRevisionSummary,
} from "~/types/surveyAuthoring";
import {
  CreateSurveyAuthoringProjectSchema,
  CreateSurveyAuthoringRevisionSchema,
  SaveSurveyAuthoringDraftSchema,
  SurveyAuthoringProjectAnswerSchema,
  SurveyAuthoringProjectIdSchema,
  SurveyAuthoringRevisionAnswerSchema,
  SurveyAuthoringRevisionIdSchema,
  SurveyAuthoringTeamSchema,
  type SurveyIdCheck,
  SurveyIdCheckSchema,
  withPresentation,
} from "~/types/surveyAuthoring";
import { handleApiResponse, readWriteAnswer } from "../fetchUtils";

/**
 * Whether this deployment accepts Surveyverksted writes. The write functions
 * enforce the same rule; this lets the page explain it before anyone tries.
 */
export const fetchSurveyAuthoringAccessServerFn = createServerFn({
  method: "GET",
})
  .middleware([authMiddleware])
  .handler(
    async (): Promise<SurveyAuthoringAccess> => ({
      canSave: !isPublicDemo(),
    }),
  );

export const fetchSurveyAuthoringProjectsServerFn = createServerFn({
  method: "GET",
})
  .middleware([authMiddleware])
  .validator(SurveyAuthoringTeamSchema)
  .handler(
    async ({ data, context }): Promise<SurveyAuthoringProjectSummary[]> => {
      if (isMockMode()) {
        const { listMockSurveyProjects } = await import(
          "~/mock/surveyAuthoring"
        );
        await mockDelay();
        return listMockSurveyProjects(data.team);
      }

      const { backendUrl, oboToken } = context as AuthContext;
      const response = await lumiApiFetch(
        buildUrl(backendUrl, "/api/v1/intern/authoring/projects", {
          team: data.team,
        }),
        { headers: getHeaders(oboToken) },
      );
      await handleApiResponse(response);
      return ((await response.json()) as SurveyAuthoringProjectSummary[]).map(
        withPresentation,
      );
    },
  );

export const fetchSurveyAuthoringProjectServerFn = createServerFn({
  method: "GET",
})
  .middleware([authMiddleware])
  .validator(SurveyAuthoringProjectIdSchema)
  .handler(async ({ data, context }): Promise<SurveyAuthoringProject> => {
    if (isMockMode()) {
      const { getMockSurveyProject } = await import("~/mock/surveyAuthoring");
      await mockDelay();
      const project = getMockSurveyProject(data.team, data.projectId);
      if (!project) throw new Error("Survey project not found");
      return project;
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(
        backendUrl,
        `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}`,
        { team: data.team },
      ),
      { headers: getHeaders(oboToken) },
    );
    await handleApiResponse(response);
    return withPresentation((await response.json()) as SurveyAuthoringProject);
  });

export const deleteSurveyAuthoringProjectServerFn = createServerFn({
  method: "POST",
})
  .middleware([authMiddleware])
  .validator(SurveyAuthoringProjectIdSchema)
  .handler(async ({ data, context }): Promise<void> => {
    refuseWriteInPublicDemo();
    if (isMockMode()) {
      const { deleteMockSurveyProject } = await import(
        "~/mock/surveyAuthoring"
      );
      await mockDelay();
      if (!deleteMockSurveyProject(data.team, data.projectId)) {
        throw new Error("Survey project not found");
      }
      return;
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(
        backendUrl,
        `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}`,
        { team: data.team },
      ),
      { method: "DELETE", headers: getHeaders(oboToken) },
    );
    await handleApiResponse(response);
  });

export const createSurveyAuthoringProjectServerFn = createServerFn({
  method: "POST",
})
  .middleware([authMiddleware])
  .validator(CreateSurveyAuthoringProjectSchema)
  .handler(async ({ data, context }): Promise<SurveyAuthoringProject> => {
    refuseWriteInPublicDemo();
    if (isMockMode()) {
      const { createMockSurveyProject } = await import(
        "~/mock/surveyAuthoring"
      );
      await mockDelay();
      return createMockSurveyProject(
        data as Parameters<typeof createMockSurveyProject>[0],
      );
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(backendUrl, "/api/v1/intern/authoring/projects", {
        team: data.team,
      }),
      {
        method: "POST",
        headers: getHeaders(oboToken),
        body: JSON.stringify({
          name: data.name,
          surveyId: data.surveyId,
          document: data.document,
          presentation: data.presentation,
        }),
      },
    );
    await handleApiResponse(response);
    return withPresentation((await response.json()) as SurveyAuthoringProject);
  });

export const saveSurveyAuthoringDraftServerFn = createServerFn({
  method: "POST",
})
  .middleware([authMiddleware])
  .validator(SaveSurveyAuthoringDraftSchema)
  .handler(async ({ data, context }): Promise<SurveyAuthoringProject> => {
    refuseWriteInPublicDemo();
    if (isMockMode()) {
      const { saveMockSurveyProject } = await import("~/mock/surveyAuthoring");
      await mockDelay();
      return saveMockSurveyProject(
        data as Parameters<typeof saveMockSurveyProject>[0],
      );
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(
        backendUrl,
        `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}/draft`,
        { team: data.team },
      ),
      {
        method: "PUT",
        headers: getHeaders(oboToken),
        body: JSON.stringify({
          expectedVersion: data.expectedVersion,
          name: data.name,
          surveyId: data.surveyId,
          document: data.document,
          presentation: data.presentation,
        }),
      },
    );
    await handleApiResponse(response);
    return withPresentation(
      await readWriteAnswer(response, SurveyAuthoringProjectAnswerSchema),
    );
  });

export const fetchSurveyIdCheckServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(SurveyAuthoringProjectIdSchema)
  .handler(async ({ data, context }): Promise<SurveyIdCheck> => {
    if (isMockMode()) {
      const { getMockSurveyProject } = await import("~/mock/surveyAuthoring");
      const project = getMockSurveyProject(data.team, data.projectId);
      if (!project) throw new Error("Survey project not found");
      return {
        draftVersion: project.draftVersion,
        registered: false,
        changes: [],
      };
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(
        backendUrl,
        `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}/survey-id-check`,
        { team: data.team },
      ),
      { headers: getHeaders(oboToken) },
    );
    await handleApiResponse(response);
    return SurveyIdCheckSchema.parse(await response.json());
  });

export const fetchSurveyAuthoringRevisionsServerFn = createServerFn({
  method: "GET",
})
  .middleware([authMiddleware])
  .validator(SurveyAuthoringProjectIdSchema)
  .handler(
    async ({ data, context }): Promise<SurveyAuthoringRevisionSummary[]> => {
      if (isMockMode()) {
        const { listMockSurveyRevisions } = await import(
          "~/mock/surveyAuthoring"
        );
        await mockDelay();
        return listMockSurveyRevisions(data.team, data.projectId);
      }

      const { backendUrl, oboToken } = context as AuthContext;
      const response = await lumiApiFetch(
        buildUrl(
          backendUrl,
          `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}/revisions`,
          { team: data.team },
        ),
        { headers: getHeaders(oboToken) },
      );
      await handleApiResponse(response);
      return ((await response.json()) as SurveyAuthoringRevisionSummary[]).map(
        withPresentation,
      );
    },
  );

export const createSurveyAuthoringRevisionServerFn = createServerFn({
  method: "POST",
})
  .middleware([authMiddleware])
  .validator(CreateSurveyAuthoringRevisionSchema)
  .handler(async ({ data, context }): Promise<SurveyAuthoringRevision> => {
    refuseWriteInPublicDemo();
    if (isMockMode()) {
      const { createMockSurveyRevision } = await import(
        "~/mock/surveyAuthoring"
      );
      await mockDelay();
      return createMockSurveyRevision(data);
    }

    const { backendUrl, oboToken } = context as AuthContext;
    const response = await lumiApiFetch(
      buildUrl(
        backendUrl,
        `/api/v1/intern/authoring/projects/${encodeURIComponent(data.projectId)}/revisions`,
        { team: data.team },
      ),
      {
        method: "POST",
        headers: getHeaders(oboToken),
        body: JSON.stringify({
          expectedDraftVersion: data.expectedDraftVersion,
        }),
      },
    );
    await handleApiResponse(response);
    return withPresentation(
      await readWriteAnswer(response, SurveyAuthoringRevisionAnswerSchema),
    );
  });

export const fetchSurveyAuthoringRevisionServerFn = createServerFn({
  method: "GET",
})
  .middleware([authMiddleware])
  .validator(SurveyAuthoringRevisionIdSchema)
  .handler(
    async ({ data, context }): Promise<SurveyAuthoringRevisionDetail> => {
      if (isMockMode()) {
        const { getMockSurveyRevisionDetail } = await import(
          "~/mock/surveyAuthoring"
        );
        await mockDelay();
        const detail = getMockSurveyRevisionDetail(data.team, data.revisionId);
        if (!detail) throw new Error("Survey revision not found");
        return detail;
      }

      const { backendUrl, oboToken } = context as AuthContext;
      const response = await lumiApiFetch(
        buildUrl(
          backendUrl,
          `/api/v1/intern/authoring/revisions/${encodeURIComponent(data.revisionId)}`,
          { team: data.team },
        ),
        { headers: getHeaders(oboToken) },
      );
      await handleApiResponse(response);
      const detail = (await response.json()) as SurveyAuthoringRevisionDetail;
      return {
        revision: withPresentation(detail.revision),
        previousRevision: detail.previousRevision
          ? withPresentation(detail.previousRevision)
          : null,
      };
    },
  );
