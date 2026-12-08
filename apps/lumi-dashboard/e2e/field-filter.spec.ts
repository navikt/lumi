import { expect, type Page, test } from "@playwright/test";

async function gotoSurveyCustom(page: Page, url = "/?surveyId=survey-custom") {
  await page.goto(url);
  await expect(page.locator("main")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("field-stats-section")).toBeVisible({
    timeout: 10000,
  });
}

test.describe("Field filters", () => {
  test("clicking a choice bar updates the URL with a choice filter", async ({
    page,
  }) => {
    await gotoSurveyCustom(page);

    const roleField = page.getByRole("region", { name: "Rolle", exact: true });
    await expect(
      roleField.getByRole("heading", { name: "Rolle", level: 3 }),
    ).toBeVisible();
    const employer = roleField.getByRole("button", {
      name: /^Arbeidsgiver\s*– valgt periode/,
    });
    await employer.click();

    await expect
      .poll(() => new URL(page.url()).searchParams.get("choice"))
      .toBe("role:Arbeidsgiver");
    await expect(employer).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "Fjern filter Rolle: Arbeidsgiver" }),
    ).toBeVisible();
  });

  test("navigating with a choice filter shows a chip that can be removed", async ({
    page,
  }) => {
    await gotoSurveyCustom(
      page,
      "/?surveyId=survey-custom&choice=role%3AArbeidsgiver",
    );

    await expect(page.getByText("Rolle: Arbeidsgiver")).toBeVisible();

    await page
      .getByRole("button", {
        name: "Fjern filter Rolle: Arbeidsgiver",
      })
      .click();

    await expect
      .poll(() => new URL(page.url()).searchParams.get("choice"))
      .toBeNull();
  });

  test("navigating with a rating filter shows a rating chip", async ({
    page,
  }) => {
    await gotoSurveyCustom(
      page,
      "/?surveyId=survey-custom&rating=satisfaction%3A5",
    );

    await expect(page.getByText("Hvor fornøyd er du?: 5")).toBeVisible();
  });

  test("choice and rating filters can be active at the same time", async ({
    page,
  }) => {
    await page.goto(
      "/?surveyId=survey-custom&choice=role%3AArbeidsgiver&rating=satisfaction%3A5",
    );
    await expect(page.locator("main")).toBeVisible({ timeout: 15000 });

    // Both filter params should be present in the URL
    await expect
      .poll(() => new URL(page.url()).searchParams.get("choice"))
      .toBe("role:Arbeidsgiver");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("rating"))
      .toBe("satisfaction:5");

    // Both filter chips should render (labels may use fallbacks when stats are masked)
    const removeButtons = page.getByRole("button", { name: /Fjern filter/ });
    await expect(removeButtons.first()).toBeVisible({ timeout: 10000 });
    await expect(removeButtons).toHaveCount(2);
  });
});

test("searches tags across surveys and keeps question labels out of the results", async ({
  page,
}) => {
  await page.goto("/feedback?dateMode=relative&periodPreset=sinceFirst");
  const search = page.getByRole("textbox", { name: "Søk" });
  await expect(search).toHaveAttribute(
    "placeholder",
    "Søk i svartekst og tags",
  );
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "Lav score" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await search.fill("Er oppfølgingsplanen til hjelp for deg?");
  await expect(
    page.getByText("Ingen treff med gjeldende filtre"),
  ).toBeVisible();
  await search.fill("📱 Mobil/Tablet");
  await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();
});
