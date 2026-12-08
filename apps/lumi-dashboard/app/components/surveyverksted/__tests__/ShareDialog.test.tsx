import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  ShareDialog,
  type ShareDialogProps,
} from "~/components/surveyverksted/ShareDialog";

const props: ShareDialogProps = {
  open: true,
  onClose: () => {},
  status: "ready",
  validationMessage: null,
  validationLocation: null,
  nextRevisionNumber: 2,
  stats: { pages: 1, questions: 1 },
  document: {
    authoringSchemaVersion: 1,
    type: "custom",
    pages: [
      {
        id: "side",
        questions: [{ id: "s", type: "text", prompt: "Hva tenker du?" }],
      },
    ],
  },
  surveyId: "test",
  comparisonStatus: "ready",
  previousRevision: undefined,
  revisions: [],
  team: "team-esyfo",
  freezing: false,
  freezeError: null,
  onFreeze: () => {},
  onOpenSettings: () => {},
  saveErrorMessage: null,
  onRetrySave: () => {},
};

describe("ShareDialog", () => {
  it("names the save failure and offers a retry instead of an eternal spinner", async () => {
    const onRetrySave = vi.fn();
    render(
      <ShareDialog
        {...props}
        status="save-error"
        saveErrorMessage="Survey project not found"
        onRetrySave={onRetrySave}
      />,
    );
    expect(
      screen.getByText(/Utkastet ble ikke lagret: Survey project not found/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Du kan dele når alt er lagret/),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Prøv å lagre igjen" }),
    );
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it("waits for the comparison and permits sharing a draft when history is unavailable", async () => {
    const onFreeze = vi.fn();
    const { rerender } = render(
      <ShareDialog {...props} comparisonStatus="loading" onFreeze={onFreeze} />,
    );
    const share = screen.getByRole("button", { name: "Del versjon 2" });
    expect(share).toBeDisabled();
    expect(
      screen.getByText(/Sammenligner med tidligere delt versjon/),
    ).toBeInTheDocument();
    rerender(
      <ShareDialog
        {...props}
        comparisonStatus="unavailable"
        onFreeze={onFreeze}
      />,
    );
    expect(
      screen.getByText(/Kunne ikke hente tidligere delt versjon/),
    ).toBeInTheDocument();
    await userEvent.click(share);
    expect(onFreeze).toHaveBeenCalledOnce();
  });
});
