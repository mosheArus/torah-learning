// The imperative dialog engine: the promise-based contract every ported view
// relies on — confirm resolves true/false, prompt resolves the typed string.

import { describe, expect, test } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DialogHost, confirmModal, promptModal } from "./dialogs";

describe("DialogHost", () => {
  test("confirmModal resolves true on confirm, false on cancel", async () => {
    render(<DialogHost />);

    const p1 = confirmModal({ title: "למחוק?", confirmLabel: "מחק", danger: true });
    const del = await screen.findByRole("button", { name: "מחק" });
    fireEvent.click(del);
    await expect(p1).resolves.toBe(true);

    const p2 = confirmModal({ title: "שוב?" });
    const cancel = await screen.findByRole("button", { name: "ביטול" });
    fireEvent.click(cancel);
    await expect(p2).resolves.toBe(false);
  });

  test("promptModal resolves the typed value, null on cancel", async () => {
    render(<DialogHost />);

    const p = promptModal({ title: "שם חדש", value: "ישן" });
    const input = (await screen.findByRole("textbox")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("ישן"));
    fireEvent.change(input, { target: { value: "חדש" } });
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    await expect(p).resolves.toBe("חדש");

    const p2 = promptModal({ title: "עוד אחד" });
    fireEvent.click(await screen.findByRole("button", { name: "ביטול" }));
    await expect(p2).resolves.toBeNull();
  });
});
