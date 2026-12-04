import { expect, test } from "@playwright/test";

for (const kind of ["dock", "inline"]) {
  test(`${kind} uses the viewport of the frame it is portalled into`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(
      `/iframe.html?viewMode=story&id=tester-survey-i-iframe--${kind}`,
    );

    const frame = page.frameLocator('iframe[title="Survey i iframe"]');
    const mobileQuestion = frame.getByRole("radiogroup", {
      name: /Spørsmål for mobil/,
    });
    const tabletQuestion = frame.getByRole("radiogroup", {
      name: /Spørsmål for nettbrett/,
    });
    await expect(mobileQuestion).toBeVisible();
    await expect(tabletQuestion).toHaveCount(0);

    await page.getByRole("button", { name: "Utvid iframe" }).click();
    await expect(tabletQuestion).toBeVisible();
    await expect(mobileQuestion).toHaveCount(0);

    await tabletQuestion.getByRole("radio", { name: /^5\./ }).click();
    await frame.getByRole("button", { name: "Send", exact: true }).click();
    const context = page.getByTestId("innsendt-kontekst");
    await expect(context).toContainText('"deviceType":"tablet"');
    expect(JSON.parse((await context.textContent()) ?? "null")).toEqual({
      deviceType: "tablet",
      screenResolutionBucket: "1280-1919",
    });
  });
}
