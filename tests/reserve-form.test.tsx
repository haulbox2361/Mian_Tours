// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReserveForm } from "@/components/site/reserve-form";
import { TourFilters } from "@/components/site/tour-filters";
import { SeatMeter } from "@/components/site/seat-meter";

const action = vi.fn();
vi.mock("@/app/(site)/tours/[slug]/actions", () => ({ reserveSeatAction: (...a: unknown[]) => action(...a) }));

beforeEach(() => action.mockReset());
afterEach(cleanup);

const props = { tourSlug: "naran-june", idempotencyKey: "11111111-1111-4111-8111-111111111111", seatsRemaining: 8, pricePerPersonMinor: 4_500_000, currencyCode: "PKR", whatsappNumber: "0300 1234567" };

describe("ReserveForm", () => {
  it("renders labelled fields, sends the tour and idempotency key, and has a hidden honeypot", () => {
    const { container } = render(<ReserveForm {...props} />);
    for (const l of [/full name/i, /phone number/i, /whatsapp number/i, /email/i, /adults/i, /children/i, /special requirements/i]) expect(screen.getByLabelText(l)).toBeTruthy();
    expect((container.querySelector('input[name="tourSlug"]') as HTMLInputElement).value).toBe("naran-june");
    expect((container.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value).toBe(props.idempotencyKey);
    const trap = container.querySelector('input[name="website"]') as HTMLInputElement;
    expect(trap.tabIndex).toBe(-1);
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
  });
  it("shows a live estimate that follows the number of travellers", async () => {
    render(<ReserveForm {...props} />);
    expect(screen.getByText(/1 traveller ×/)).toBeTruthy();
    await userEvent.clear(screen.getByLabelText(/adults/i));
    await userEvent.type(screen.getByLabelText(/adults/i), "2");
    await userEvent.clear(screen.getByLabelText(/children/i));
    await userEvent.type(screen.getByLabelText(/children/i), "1");
    expect(screen.getByText(/3 travellers ×/)).toBeTruthy();
    expect(screen.getByText(/135,000/)).toBeTruthy();
  });
  it("makes clear that this is a request, not a confirmed booking, and that nothing is charged", () => {
    render(<ReserveForm {...props} />);
    expect(screen.getByText(/does not confirm your booking/i)).toBeTruthy();
    expect(screen.getByText(/No payment is taken online/i)).toBeTruthy();
  });
  it("limits the number inputs to the seats that remain", () => {
    render(<ReserveForm {...props} />);
    expect(screen.getByLabelText(/adults/i).getAttribute("max")).toBe("8");
    expect(screen.getByLabelText(/adults/i).getAttribute("min")).toBe("1");
  });
  it("submits the entered values to the server action", async () => {
    action.mockResolvedValue({ status: "idle" });
    render(<ReserveForm {...props} />);
    await userEvent.type(screen.getByLabelText(/full name/i), "Ali Khan");
    await userEvent.type(screen.getByLabelText(/phone number/i), "03001234567");
    await userEvent.click(screen.getByRole("button", { name: /send reservation request/i }));
    await waitFor(() => expect(action).toHaveBeenCalled());
    const fd = action.mock.calls[0][1] as FormData;
    expect(fd.get("fullName")).toBe("Ali Khan");
    expect(fd.get("phone")).toBe("03001234567");
    expect(fd.get("tourSlug")).toBe("naran-june");
    expect(fd.get("adults")).toBe("1");
  });
  it("shows server validation errors next to the right fields and keeps the form", async () => {
    action.mockResolvedValue({ status: "error", error: "Please check the highlighted fields.", fieldErrors: { phone: ["Enter a valid phone number"], fullName: ["Enter your full name"] } });
    render(<ReserveForm {...props} />);
    await userEvent.click(screen.getByRole("button", { name: /send reservation request/i }));
    expect(await screen.findByText("Enter a valid phone number")).toBeTruthy();
    expect(screen.getByLabelText(/phone number/i).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText(/full name/i).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByRole("alert").some((a) => a.textContent === "Please check the highlighted fields.")).toBe(true);
  });
  it("shows a server-level problem such as no seats left", async () => {
    action.mockResolvedValue({ status: "error", error: "Sorry, this tour is fully booked." });
    render(<ReserveForm {...props} />);
    await userEvent.click(screen.getByRole("button", { name: /send reservation request/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("fully booked");
  });
  it("on success shows the reference, estimated total, the confirmation caveat and a WhatsApp link with the reference", async () => {
    action.mockResolvedValue({ status: "success", reservation: { reference: "MTT-S-2701-ABCDE", seats: 3, totalMinor: 13_500_000, currencyCode: "PKR", tourTitle: "Naran Group Tour", duplicate: false } });
    render(<ReserveForm {...props} />);
    await userEvent.click(screen.getByRole("button", { name: /send reservation request/i }));
    expect(await screen.findByText("MTT-S-2701-ABCDE")).toBeTruthy();
    expect(screen.getByText(/135,000/)).toBeTruthy();
    expect(screen.getByText(/not a confirmed booking/i)).toBeTruthy();
    const wa = screen.getByRole("link", { name: /whatsapp/i });
    expect(wa.getAttribute("href")).toContain("https://wa.me/923001234567?text=");
    expect(decodeURIComponent(wa.getAttribute("href")!)).toContain("MTT-S-2701-ABCDE");
    expect(screen.queryByRole("button", { name: /send reservation request/i })).toBeNull();
  });
  it("hides the WhatsApp option when no number is configured", async () => {
    action.mockResolvedValue({ status: "success", reservation: { reference: "MTT-S-2701-ZZZZZ", seats: 1, totalMinor: 1, currencyCode: "PKR", tourTitle: "T", duplicate: false } });
    render(<ReserveForm {...props} whatsappNumber={null} />);
    await userEvent.click(screen.getByRole("button", { name: /send reservation request/i }));
    await screen.findByText("MTT-S-2701-ZZZZZ");
    expect(screen.queryByRole("link", { name: /whatsapp/i })).toBeNull();
  });
});

describe("TourFilters", () => {
  const options = { destinations: [{ slug: "naran", name: "Naran" }, { slug: "hunza", name: "Hunza" }], cities: [{ id: "c1", name: "Lahore" }], tourTypes: ["family", "adventure"] };
  it("is a GET form to /tours with every filter the spec asks for", () => {
    const { container } = render(<TourFilters options={options} values={{}} currency="PKR" />);
    const form = container.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/tours");
    for (const l of [/^destination/i, /departure city/i, /departing from/i, /departing until/i, /budget per person/i, /duration/i, /tour type/i]) expect(screen.getByLabelText(l)).toBeTruthy();
    expect(screen.getByLabelText(/budget per person \(PKR\)/i)).toBeTruthy();
  });
  it("only offers values that exist, and keeps the chosen values selected", () => {
    render(<TourFilters options={options} values={{ destination: "hunza", type: "adventure", maxPrice: "50000", duration: "4-7", from: "2027-06-01" }} currency="PKR" />);
    expect((screen.getByLabelText(/^destination/i) as HTMLSelectElement).value).toBe("hunza");
    expect(Array.from((screen.getByLabelText(/^destination/i) as HTMLSelectElement).options).map((o) => o.text)).toEqual(["All destinations", "Naran", "Hunza"]);
    expect((screen.getByLabelText(/tour type/i) as HTMLSelectElement).value).toBe("adventure");
    expect(Array.from((screen.getByLabelText(/tour type/i) as HTMLSelectElement).options).map((o) => o.text)).toEqual(["All types", "Family", "Adventure"]);
    expect((screen.getByLabelText(/budget/i) as HTMLInputElement).value).toBe("50000");
    expect((screen.getByLabelText(/duration/i) as HTMLSelectElement).value).toBe("4-7");
    expect((screen.getByLabelText(/departing from/i) as HTMLInputElement).value).toBe("2027-06-01");
  });
  it("has a Reset link back to the unfiltered list", () => {
    render(<TourFilters options={options} values={{}} currency="PKR" />);
    expect(screen.getByRole("link", { name: "Reset" }).getAttribute("href")).toBe("/tours");
  });
});

describe("SeatMeter", () => {
  it("reports seats booked to assistive technology", () => {
    render(<SeatMeter remaining={12} total={20} />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("8");
    expect(bar.getAttribute("aria-valuemax")).toBe("20");
    expect(bar.getAttribute("aria-valuetext")).toBe("8 of 20 seats booked");
  });
  it("copes with a sold-out and an empty tour", () => {
    const { rerender } = render(<SeatMeter remaining={0} total={20} />);
    expect(screen.getByText("Fully booked")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("20");
    rerender(<SeatMeter remaining={20} total={20} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });
});
