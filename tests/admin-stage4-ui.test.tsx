// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminForm } from "@/components/admin/admin-form";
import { ImageListEditor } from "@/components/admin/image-list-editor";
import { ItineraryEditor } from "@/components/admin/itinerary-editor";
import { formToRaw } from "@/lib/admin-form";
import { vehicleRateFields } from "@/app/admin/vehicles/fields";
import { tourFields } from "@/app/admin/tours/fields";

const push = vi.fn(), refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => "/admin/tours" }));
beforeEach(() => { push.mockReset(); refresh.mockReset(); });
afterEach(cleanup);

const imgs = [
  { id: "a", url: "https://x.example/a.jpg", altText: "First" },
  { id: "b", url: "https://x.example/b.jpg", altText: null },
  { id: "c", url: "https://x.example/c.jpg", altText: null },
];
const ok = { ok: true as const, data: undefined };

describe("ImageListEditor", () => {
  it("labels the first photo as the main one and disables impossible moves", () => {
    render(<ImageListEditor images={imgs} add={vi.fn()} remove={vi.fn()} reorder={vi.fn()} />);
    expect(screen.getByText(/Main photo/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Move photo 1 up" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Move photo 3 down" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("sends the new order when a photo is moved, then refreshes", async () => {
    const reorder = vi.fn().mockResolvedValue(ok);
    render(<ImageListEditor images={imgs} add={vi.fn()} remove={vi.fn()} reorder={reorder} />);
    await userEvent.click(screen.getByRole("button", { name: "Move photo 2 up" }));
    await waitFor(() => expect(reorder).toHaveBeenCalledWith(["b", "a", "c"]));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
  it("shows the server's message when a reorder is refused", async () => {
    const reorder = vi.fn().mockResolvedValue({ ok: false, error: "The photo list changed. Reload and try again.", code: "CONFLICT" });
    render(<ImageListEditor images={imgs} add={vi.fn()} remove={vi.fn()} reorder={reorder} />);
    await userEvent.click(screen.getByRole("button", { name: "Move photo 1 down" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/list changed/);
  });
  it("removes only after the inline confirmation", async () => {
    const remove = vi.fn().mockResolvedValue(ok);
    render(<ImageListEditor images={[imgs[0]]} add={vi.fn()} remove={remove} reorder={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /yes, remove/i }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("a"));
  });
  it("submits a new photo link and keeps the typed link when the server refuses it", async () => {
    const add = vi.fn().mockResolvedValue({ ok: false, error: "Please check the highlighted fields.", code: "VALIDATION", fieldErrors: { url: ["Image links must start with https://"] } });
    render(<ImageListEditor images={[]} add={add} remove={vi.fn()} reorder={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/image link/i), "http://bad.example/x.jpg");
    await userEvent.click(screen.getByRole("button", { name: /add photo/i }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect((add.mock.calls[0][0] as FormData).get("url")).toBe("http://bad.example/x.jpg");
    expect(await screen.findByText(/must start with https/)).toBeTruthy();
    expect((screen.getByLabelText(/image link/i) as HTMLInputElement).value).toBe("http://bad.example/x.jpg");
  });
});

describe("ItineraryEditor", () => {
  it("numbers days by their order and saves them", async () => {
    const save = vi.fn().mockResolvedValue(ok);
    render(<ItineraryEditor initial={[{ dayNumber: 1, title: "Arrive", description: null }, { dayNumber: 2, title: "Lake", description: "Boat ride" }]} maxDays={3} save={save} />);
    await userEvent.click(screen.getByRole("button", { name: "Move day 2 up" }));
    await userEvent.click(screen.getByRole("button", { name: "Save itinerary" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith([
      { dayNumber: 1, title: "Lake", description: "Boat ride" }, { dayNumber: 2, title: "Arrive", description: null },
    ]));
  });
  it("stops adding days at the tour length and refuses an empty title without calling the server", async () => {
    const save = vi.fn();
    render(<ItineraryEditor initial={[]} maxDays={1} save={save} />);
    await userEvent.click(screen.getByRole("button", { name: "Add day" }));
    expect((screen.getByRole("button", { name: "Add day" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Save itinerary" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/title/i);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("catalog forms", () => {
  const rate = vehicleRateFields({ seasons: [], currencies: [{ value: "PKR", label: "PKR" }], destinations: [] });
  it("hides the price for a price-on-request vehicle rate and sends no price", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    render(<AdminForm fields={rate} initial={{ pricingModel: "per_day", currencyCode: "PKR" }} action={action} />);
    expect(screen.getByLabelText(/^price(?!d)/i)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText(/priced/i), "custom_quote");
    expect(screen.queryByLabelText(/^price(?!d)/i)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect((action.mock.calls[0][0] as FormData).has("priceMinor")).toBe(false);
  });
  it("tour form reads money and lists exactly, and an empty optional URL name becomes null", () => {
    const fields = tourFields({ destinations: [], cities: [], packages: [], currencies: [], isNew: true });
    const fd = new FormData();
    fd.set("title", "Hunza"); fd.set("slug", ""); fd.set("pricePerPersonMinor", "45,000.50"); fd.set("totalSeats", "12"); fd.set("included", "Breakfast\n\n  Hotel  \n");
    const { raw, errors } = formToRaw(fd, fields);
    expect(errors).toEqual({});
    expect(raw).toMatchObject({ title: "Hunza", slug: null, pricePerPersonMinor: 4_500_050, totalSeats: 12, included: ["Breakfast", "Hotel"], isFeatured: false });
    fd.set("pricePerPersonMinor", "12.345");
    expect(formToRaw(fd, fields).errors.pricePerPersonMinor).toBeTruthy();
  });
});
