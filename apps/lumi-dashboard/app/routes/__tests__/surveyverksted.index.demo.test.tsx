import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createSurveyAuthoringProjectServerFn,
  fetchSurveyAuthoringAccessServerFn,
  fetchSurveyAuthoringProjectsServerFn,
  fetchTeamsServerFn,
} from "~/server/actions";
import { Route as SurveyWorkshopIndexRoute } from "../surveyverksted.index";

vi.mock("~/server/actions", () => ({
  createSurveyAuthoringProjectServerFn: vi.fn(),
  deleteSurveyAuthoringProjectServerFn: vi.fn(),
  fetchSurveyAuthoringAccessServerFn: vi.fn(),
  fetchSurveyAuthoringProjectsServerFn: vi.fn(),
  fetchTeamsServerFn: vi.fn(),
}));

async function renderIndex(canSave: boolean) {
  vi.mocked(fetchTeamsServerFn).mockResolvedValue({
    teams: { "team-esyfo": ["app-a"] },
  });
  vi.mocked(fetchSurveyAuthoringAccessServerFn).mockResolvedValue({ canSave });
  vi.mocked(fetchSurveyAuthoringProjectsServerFn).mockResolvedValue([]);

  const rootRoute = createRootRoute();
  const workshopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/surveyverksted",
  });
  const indexRoute = SurveyWorkshopIndexRoute.update({
    id: "/",
    path: "/",
    getParentRoute: () => workshopRoute,
  } as never);
  const router = createRouter({
    routeTree: rootRoute.addChildren([workshopRoute.addChildren([indexRoute])]),
    history: createMemoryHistory({ initialEntries: ["/surveyverksted"] }),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  await router.load();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("Ingen surveyer ennå");
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("starting a survey draft", () => {
  it("explains the demo inside the form instead of offering a create button", async () => {
    await renderIndex(false);

    expect(
      screen.getAllByRole("link", { name: "Logg inn i Lumi-dashboardet" }),
    ).toHaveLength(1);
    expect(screen.getByText(/Demoen lagrer ikke utkast/)).toBeInTheDocument();
    const choices = screen.getAllByRole("radio");
    expect(choices).toHaveLength(5);
    await userEvent.click(screen.getByRole("radio", { name: /Top Tasks/ }));
    expect(screen.getByRole("radio", { name: /Top Tasks/ })).toBeChecked();
    expect(createSurveyAuthoringProjectServerFn).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("textbox", { name: "Navn på utkastet" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Opprett utkast" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Demoen har ingen utkast. Teamets surveyer vises her i Lumi-dashboardet.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Utkastet lagres for teamet/),
    ).not.toBeInTheDocument();
  });

  it("explains missing fields and focuses the first missing answer", async () => {
    const user = userEvent.setup();
    await renderIndex(true);
    const submit = screen.getByRole("button", { name: "Opprett utkast" });
    await user.click(submit);
    const firstType = screen.getByRole("radio", {
      name: /Hva synes brukerne om tjenesten\?/,
    });
    expect(firstType).toHaveFocus();
    expect(firstType).toHaveAccessibleDescription(
      /Velg en surveytype for å opprette utkastet/,
    );
    await user.click(firstType);
    await user.click(submit);
    expect(
      screen.getByRole("textbox", { name: "Navn på utkastet" }),
    ).toHaveFocus();
    await user.type(screen.getByLabelText("Navn på utkastet"), "Opplevelsen");
    const id = screen.getByLabelText("Foreslått survey-ID");
    await user.clear(id);
    await user.click(submit);
    expect(id).toHaveFocus();
    expect(id).toHaveAccessibleDescription(/Skriv en survey-ID/);
    expect(createSurveyAuthoringProjectServerFn).not.toHaveBeenCalled();
  });

  it("keeps the full form where drafts can be saved", async () => {
    await renderIndex(true);

    expect(
      screen.getByRole("textbox", { name: "Navn på utkastet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Opprett utkast" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Utkastet lagres for teamet/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Demoen lagrer ikke utkast/),
    ).not.toBeInTheDocument();
  });
});
