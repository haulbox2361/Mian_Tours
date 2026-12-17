// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuotationEditor, parseRows, type EditorInitial, type Row } from "@/components/admin/quotation-editor";

const push = vi.fn(), refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => "/admin/quotations" }));
const save = vi.fn(), send = vi.fn(), del = vi.fn();
vi.mock("@/app/admin/quotations/actions", () => ({
  saveQuotationAction: (...a: unknown[]) => save(...a), sendQuotationAction: (...a: unknown[]) => send(...a), deleteDraftQuotationAction: (...a: unknown[]) => del(...a),
}));
beforeEach(() => { for (const m of [push, refresh, save, send, del]) m.mockReset(); save.mockResolvedValue({ ok: true, data: { message: "Saved." } }); });
afterEach(cleanup);

const initial: EditorInitial = {
  lines: [
    { category: "accommodation", description: "Serena Deluxe", quantity: 4, unitPriceMinor: 1_000_000, percentBp: null },
    { category: "tax", description: "GST", quantity: 1, unitPriceMinor: 0, percentBp: 1600 },
  ],
  notes: "", validUntil: "2099-12-31",
};
const view = (over: Partial<EditorInitial> = {}) => render(<QuotationEditor id="q1" currency="PKR" initial={{ ...initial, ...over }} shareUrl="https://wa.me/923001234567?text=hi" pdfHref="/admin/quotations/q1/pdf" />);

describe("QuotationEditor", () => {
  it("shows live totals using the same maths as the server (percentage tax after items)", () => {
    view();
    // items 4 x 10,000 = 40,000; 16% tax = 6,400
    expect(screen.getByTestId("quote-total").textContent).toMatch(/46,400/);
    expect(screen.getByLabelText("Line total, line 2").textContent).toMatch(/6,400/);
  });
  it("updates totals when a price changes and when a line is removed", async () => {
    view();
    await userEvent.clear(screen.getByLabelText("Unit price, line 1"));
    await userEvent.type(screen.getByLabelText("Unit price, line 1"), "12500.50");
    expect(screen.getByTestId("quote-total").textContent).toMatch(/58,002\.32/); // 4 x 12,500.50 = 50,002 + 16% = 58,002.32
    await userEvent.click(screen.getByRole("button", { name: "Remove line 2" }));
    expect(screen.getByTestId("quote-total").textContent).toMatch(/50,002/);
  });
  it("shows field errors and does not save while something is invalid", async () => {
    view();
    await userEvent.clear(screen.getByLabelText("Unit price, line 1"));
    await userEvent.type(screen.getByLabelText("Unit price, line 1"), "12.345");
    expect(screen.getByText(/Enter an amount such as/)).toBeTruthy();
    expect(screen.getByText(/Fix the highlighted fields/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(save).not.toHaveBeenCalled();
  });
  it("sends exact whole-number minor units to the server, never floats", async () => {
    view();
    await userEvent.clear(screen.getByLabelText("Unit price, line 1"));
    await userEvent.type(screen.getByLabelText("Unit price, line 1"), "1,234.56");
    await userEvent.type(screen.getByLabelText(/notes for the customer/i), "  Advance needed ");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [id, payload] = save.mock.calls[0];
    expect(id).toBe("q1");
    expect(payload.lines[0]).toEqual({ category: "accommodation", description: "Serena Deluxe", quantity: 4, unitPriceMinor: 123_456, percentBp: null });
    expect(payload.lines[1]).toEqual({ category: "tax", description: "GST", quantity: 1, unitPriceMinor: 0, percentBp: 1600 });
    expect(payload).toMatchObject({ notes: "Advance needed", validUntil: "2099-12-31" });
    await waitFor(() => expect(screen.getByText(/recalculated by the server/i)).toBeTruthy());
    expect(refresh).toHaveBeenCalled();
  });
  it("keeps what was typed and shows the server's message when saving fails", async () => {
    save.mockResolvedValue({ ok: false, error: "This quotation is sent and can no longer be edited.", code: "CONFLICT" });
    view();
    await userEvent.type(screen.getByLabelText(/notes for the customer/i), "keep me");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/can no longer be edited/));
    expect((screen.getByLabelText(/notes for the customer/i) as HTMLTextAreaElement).value).toBe("keep me");
  });
  it("blocks sharing and sending while there are unsaved changes, then allows them after saving", async () => {
    view();
    const sendBtn = () => screen.getByRole("button", { name: "Mark as sent" }) as HTMLButtonElement;
    expect(sendBtn().disabled).toBe(false);
    expect(screen.getByRole("link", { name: "Download PDF" }).getAttribute("aria-disabled")).toBeNull();
    await userEvent.type(screen.getByLabelText(/notes for the customer/i), "x");
    expect(sendBtn().disabled).toBe(true);
    expect(screen.getByRole("link", { name: "Download PDF" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("link", { name: "Send on WhatsApp" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(sendBtn().disabled).toBe(false));
  });
  it("explains what is missing before sending: unpriced item, no validity date", () => {
    view({ validUntil: "", lines: [{ category: "services", description: "Guide (price to be confirmed)", quantity: 1, unitPriceMinor: 0, percentBp: null }, ...initial.lines] });
    expect(screen.getByText(/Some items have no price yet/)).toBeTruthy();
    expect(screen.getByText(/Set the date until which this quotation is valid/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Mark as sent" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("adds charge, discount and tax lines and lets a percentage be chosen only for those", async () => {
    view({ lines: [] });
    expect(screen.getByText(/No lines yet/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.queryByLabelText(/Calculate line 1 as a percentage/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add discount" }));
    await userEvent.click(screen.getByLabelText("Calculate line 2 as a percentage"));
    expect(screen.getByLabelText("Percentage, line 2")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Description, line 1"), "Room");
    await userEvent.type(screen.getByLabelText("Unit price, line 1"), "1000");
    await userEvent.type(screen.getByLabelText("Description, line 2"), "Group discount");
    await userEvent.type(screen.getByLabelText("Percentage, line 2"), "10");
    expect(screen.getByTestId("quote-total").textContent).toMatch(/900/);
    expect(screen.getByLabelText("Line total, line 2").textContent).toMatch(/−.*100/);
  });
  it("shows the server's per-line errors next to the right line", async () => {
    save.mockResolvedValue({ ok: false, error: "Please check the highlighted fields.", code: "VALIDATION", fieldErrors: { "lines.0.description": ["Describe the item"] } });
    view();
    await userEvent.type(screen.getByLabelText(/notes for the customer/i), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getByText("Describe the item")).toBeTruthy());
  });
});

describe("parseRows", () => {
  const row = (o: Partial<Row>): Row => ({ key: 0, category: "accommodation", mode: "amount", description: "Room", quantity: "1", price: "10", percent: "", ...o });
  it("accepts exact amounts and rejects negatives, text, 3 decimals, zero or huge quantities and a percentage on an item", () => {
    expect(parseRows([row({ price: "1500.5" })]).lines[0].unitPriceMinor).toBe(150_050);
    for (const price of ["-1", "abc", "1.234", "1e5"]) expect(parseRows([row({ price })]).errors[0]?.price).toBeTruthy();
    for (const quantity of ["0", "1.5", "-2", "100001", ""]) expect(parseRows([row({ quantity })]).errors[0]?.quantity).toBeTruthy();
    expect(parseRows([row({ mode: "percent", percent: "50" })]).lines[0].percentBp).toBeNull(); // items are never percentages
    expect(parseRows([row({ category: "tax", mode: "percent", percent: "16" })]).lines[0].percentBp).toBe(1600);
    expect(parseRows([row({ category: "tax", mode: "percent", percent: "100.01" })]).errors[0]?.percent).toBeTruthy();
    expect(parseRows([row({ description: " a " })]).errors[0]?.description).toBeTruthy();
  });
});
