// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionButton } from "@/components/admin/confirm-button";
import { AdminForm } from "@/components/admin/admin-form";
import { ruleDefaults, ruleFields } from "@/app/admin/pricing/fields";

const push = vi.fn(), refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => "/admin/pricing" }));
beforeEach(() => { push.mockReset(); refresh.mockReset(); });
afterEach(cleanup);

const fields = ruleFields({ currencies: [{ value: "PKR", label: "PKR (Pakistani Rupee)" }], seasons: [{ value: "s1", label: "Summer peak" }] });

describe("AdminForm (pricing rule form)", () => {
  it("shows percentage fields for a percentage rule and amount fields for a fixed rule, and a promo code only for discounts", async () => {
    render(<AdminForm fields={fields} initial={ruleDefaults} action={vi.fn()} />);
    expect(screen.getByLabelText(/percentage/i)).toBeTruthy();
    expect(screen.queryByLabelText(/^amount/i)).toBeNull();
    expect(screen.queryByLabelText(/promo code/i)).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText(/calculated as/i), "fixed");
    expect(screen.queryByLabelText(/percentage/i)).toBeNull();
    expect(screen.getByLabelText(/^amount/i)).toBeTruthy();
    expect(screen.getByLabelText(/currency/i)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText(/^type/i), "discount");
    expect(screen.getByLabelText(/promo code/i)).toBeTruthy();
  });
  it("sends exactly the visible fields, then redirects after a successful save", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, data: { redirectTo: "/admin/pricing" } });
    render(<AdminForm fields={fields} initial={ruleDefaults} action={action} redirectTo="/elsewhere" />);
    await userEvent.type(screen.getByLabelText(/name shown/i), "Peak surcharge");
    await userEvent.type(screen.getByLabelText(/percentage/i), "7.5");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const fd = action.mock.calls[0][0] as FormData;
    expect(fd.get("name")).toBe("Peak surcharge");
    expect(fd.get("percentBp")).toBe("7.5");
    expect(fd.has("amountMinor")).toBe(false);
    expect(fd.getAll("appliesTo")).toEqual(["accommodation", "transport", "meals", "services"]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/pricing"));
  });
  it("keeps what was typed and shows the server's field errors when a save is refused", async () => {
    const action = vi.fn().mockResolvedValue({ ok: false, code: "VALIDATION", error: "Please check the highlighted fields.", fieldErrors: { name: ["Give the rule a name customers will understand"] } });
    render(<AdminForm fields={fields} initial={ruleDefaults} action={action} />);
    await userEvent.type(screen.getByLabelText(/name shown/i), "x");
    await userEvent.type(screen.getByLabelText(/percentage/i), "5");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    expect(await screen.findByText(/give the rule a name/i)).toBeTruthy();
    expect(screen.getByText("Please check the highlighted fields.")).toBeTruthy();
    expect((screen.getByLabelText(/name shown/i) as HTMLInputElement).value).toBe("x");
    expect((screen.getByLabelText(/percentage/i) as HTMLInputElement).value).toBe("5");
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/name shown/i).getAttribute("aria-invalid")).toBe("true");
  });
  it("prefills an existing rule", () => {
    render(<AdminForm fields={fields} initial={{ ...ruleDefaults, name: "Existing", percentBp: "16", appliesTo: ["meals"], isActive: false }} action={vi.fn()} />);
    expect((screen.getByLabelText(/name shown/i) as HTMLInputElement).value).toBe("Existing");
    expect((screen.getByLabelText("Meals") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Accommodation") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/^active/i) as HTMLInputElement).checked).toBe(false);
  });
});

describe("ActionButton", () => {
  it("asks for confirmation inline before a destructive action, and cancelling does nothing", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    render(<ActionButton label="Delete" confirm="Delete this rule?" action={action} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this rule?")).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(action).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: /yes, delete/i }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
  it("shows the server's refusal and does not refresh", async () => {
    const action = vi.fn().mockResolvedValue({ ok: false, code: "CONFLICT", error: "This season is used by 2 rate(s)." });
    render(<ActionButton label="Disable" action={action} />);
    await userEvent.click(screen.getByRole("button", { name: "Disable" }));
    expect((await screen.findByRole("alert")).textContent).toContain("used by 2 rate(s)");
    expect(refresh).not.toHaveBeenCalled();
  });
});
