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
    // The inline survey says what is sent; the dock has a shorter label.
    const submitLabel = kind === "dock" ? "Send" : "Send tilbakemelding";
    await frame.getByRole("button", { name: submitLabel, exact: true }).click();
    const context = page.getByTestId("innsendt-kontekst");
    await expect(context).toContainText('"deviceType":"tablet"');
    await expect(context).toContainText(
      '"viewport":{"width":900,"height":380}',
    );
  });
}
