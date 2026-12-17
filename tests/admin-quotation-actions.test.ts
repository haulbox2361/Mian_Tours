import { beforeEach, describe, expect, it, vi } from "vitest";

let token: string | undefined;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }), cookies: async () => ({ get: () => (token ? { value: token } : undefined) }) }));
vi.mock("@/server/auth/session", () => ({ readSession: async (t?: string) => (t === "good" ? { userId: "u-1", fullName: "Test", permissions: ["*"] } : null) }));
const svc = vi.hoisted(() => ({ createQuotation: vi.fn(), saveQuotation: vi.fn(), sendQuotation: vi.fn(), deleteDraftQuotation: vi.fn(), setQuotationOutcome: vi.fn() }));
vi.mock("@/server/admin/quotations", () => svc);

beforeEach(() => { token = undefined; for (const f of Object.values(svc)) f.mockReset(); });

describe("quotation server actions", () => {
  it("never reach the service without a valid session", async () => {
    const a = await import("@/app/admin/quotations/actions");
    const id = "00000000-0000-4000-8000-000000000000";
    for (const h of [undefined, "forged"]) {
      token = h;
      for (const res of [await a.createQuotationAction(id), await a.saveQuotationAction(id, {}), await a.sendQuotationAction(id), await a.deleteDraftQuotationAction(id), await a.quotationOutcomeAction(id, "accepted")]) {
        expect(res).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
      }
    }
    for (const f of Object.values(svc)) expect(f).not.toHaveBeenCalled();
  });
  it("pass the payload through unchanged for the server to validate, and return where to go next", async () => {
    const a = await import("@/app/admin/quotations/actions");
    token = "good";
    svc.createQuotation.mockResolvedValue({ id: "q-1", reference: "MT-1-Q1" });
    expect(await a.createQuotationAction("i-1")).toEqual({ ok: true, data: { redirectTo: "/admin/quotations/q-1", message: "MT-1-Q1 created." } });
    svc.saveQuotation.mockResolvedValue({ totals: { totalMinor: 123 } });
    const payload = { lines: [{ category: "tax", totalMinor: 999999 }], injected: true };
    await a.saveQuotationAction("q-1", payload);
    expect(svc.saveQuotation.mock.calls[0][2]).toBe(payload);
    svc.deleteDraftQuotation.mockResolvedValue({ inquiryId: "i-1" });
    expect(await a.deleteDraftQuotationAction("q-1")).toEqual({ ok: true, data: { redirectTo: "/admin/inquiries/i-1" } });
  });
});
