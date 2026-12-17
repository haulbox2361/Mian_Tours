// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildItinerary, validatePlan, type PlannerCatalog, type TripPlan } from "@/lib/planner";
import type { Adjustment } from "@/lib/pricing";
import { estimatePlan } from "@/lib/planner-estimate";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ID = { city: u(1), naran: u(10), hunza: u(11), hotel: u(20), dbl: u(30), fam: u(31), suv: u(40), quote: u(41), bf: u(50), hunzaOnly: u(53) };
const TODAY = "2027-05-01";
let rules: Adjustment[] = [];

const catalog: PlannerCatalog = {
  currency: "PKR",
  cities: [{ id: ID.city, name: "Lahore" }],
  destinations: [
    { id: ID.naran, slug: "naran", name: "Naran", summary: "A mountain town", coverImageUrl: null, attractions: ["Lake Saiful Muluk", "Lalazar"] },
    { id: ID.hunza, slug: "hunza", name: "Hunza", summary: null, coverImageUrl: null, attractions: [] },
  ],
  hotels: [{
    id: ID.hotel, name: "Naran Inn", destinationId: ID.naran, category: "standard", starRating: 3, description: "A calm hotel", amenities: ["Parking"], coverImageUrl: null, images: [],
    rooms: [
      { id: ID.dbl, name: "Double", description: null, maxOccupancy: 2, bedConfiguration: "1 double bed", imageUrl: null, rates: [{ seasonId: null, priceMinor: 1_000_000 }] },
      { id: ID.fam, name: "Family", description: null, maxOccupancy: 4, bedConfiguration: null, imageUrl: null, rates: [{ seasonId: null, priceMinor: 1_800_000 }] },
    ],
  }],
  vehicles: [
    { id: ID.suv, name: "SUV", vehicleType: "suv", description: null, passengerCapacity: 6, luggageCapacity: 4, imageUrl: null, rates: [{ model: "per_day", seasonId: null, priceMinor: 2_000_000 }, { model: "per_km", seasonId: null, priceMinor: 9_000 }] },
    { id: ID.quote, name: "Land Cruiser", vehicleType: "land_cruiser", description: null, passengerCapacity: 6, luggageCapacity: null, imageUrl: null, rates: [{ model: "custom_quote", seasonId: null, priceMinor: null }] },
  ],
  services: [
    { id: ID.bf, name: "Breakfast", category: "breakfast", description: null, pricingUnit: "per_person", destinationId: null, rates: [{ seasonId: null, priceMinor: 80_000 }] },
    { id: ID.hunzaOnly, name: "Hunza safari", category: "adventure", description: null, pricingUnit: "per_unit", destinationId: ID.hunza, rates: [{ seasonId: null, priceMinor: 300_000 }] },
  ],
  seasons: [],
};

const previewAction = vi.fn();
const estimateAction = vi.fn();
const submitAction = vi.fn();
vi.mock("@/app/(site)/plan-your-trip/actions", () => ({
  previewTripAction: (plan: unknown, code?: unknown) => previewAction(plan, code),
  estimateTripAction: (plan: unknown, code?: unknown) => estimateAction(plan, code),
  submitTripAction: (payload: unknown) => submitAction(payload),
}));

import { TripPlanner } from "@/components/planner/trip-planner";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as typeof window.matchMedia;
  // The mock server runs the REAL rules, like the real action does.
  rules = [];
  previewAction.mockImplementation(async (plan: TripPlan, code?: string | null) => {
    const issues = validatePlan(plan, catalog, TODAY);
    if (issues.length) return { ok: false, error: issues[0].message, code: "VALIDATION", fieldErrors: {} };
    return { ok: true, data: { itinerary: buildItinerary(plan, catalog), estimate: estimatePlan(plan, catalog, { adjustments: rules, code }) } };
  });
  estimateAction.mockImplementation(async (plan: TripPlan, code?: string | null) => {
    const issues = validatePlan(plan, catalog, TODAY);
    if (issues.length) return { ok: false, error: issues[0].message, code: "VALIDATION", fieldErrors: {} };
    return { ok: true, data: estimatePlan(plan, catalog, { adjustments: rules, code }) };
  });
  submitAction.mockResolvedValue({ ok: true, data: { reference: "MTT-C-2705-ABC234", estimatedTotalMinor: 2_000_000, currencyCode: "PKR", duplicate: false } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const renderPlanner = (whatsappNumber: string | null = "0300 1234567") => render(<TripPlanner catalog={catalog} whatsappNumber={whatsappNumber} today={TODAY} />);
const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const next = (user: ReturnType<typeof userEvent.setup>, label: string | RegExp = "Continue") => user.click(btn(label));
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });

async function toStep2(user: ReturnType<typeof userEvent.setup>) {
  await user.click(btn("Add Naran"));
  await user.click(btn("Add Hunza"));
  await next(user);
}
async function fillTravel(user: ReturnType<typeof userEvent.setup>, ret = "2027-05-14") {
  await user.selectOptions(screen.getByLabelText(/Departure city/), "Lahore");
  setDate("Departure date", "2027-05-10");
  setDate("Return date", ret);
}

describe("step 1: destinations", () => {
  it("blocks Continue until a destination is chosen, with a clear message", async () => {
    const user = userEvent.setup();
    renderPlanner();
    expect(screen.getByRole("heading", { name: /Where would you like to go/ })).toBeTruthy();
    await next(user);
    expect(screen.getAllByText(/Choose at least one destination/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: /Tell us about your travel/ })).toBeNull();
  });

  it("adds, removes and reorders destinations; the route reflects the order", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await user.click(btn("Add Naran"));
    await user.click(btn("Add Hunza"));
    const route = () => within(screen.getByRole("complementary", { name: "Your route" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(route()[0]).toContain("Naran");
    expect(route()[1]).toContain("Hunza");
    await user.click(btn("Move Hunza up"));
    expect(route()[0]).toContain("Hunza");
    expect(btn("Move Hunza up").hasAttribute("disabled")).toBe(true);
    await user.click(btn("Remove Hunza from route"));
    expect(route()).toHaveLength(1);
    // toggling from the card works too, and the card button reports its state
    expect(btn("Added ✓ Remove Naran").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("step 2: travel details", () => {
  it("requires city and dates, then splits nights evenly and lets the customer change the split", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep2(user);
    expect(screen.getByText(/Choose your departure and return dates above/)).toBeTruthy();
    await next(user);
    expect(screen.getAllByText(/Choose your departure city/).length).toBeGreaterThan(0);

    await fillTravel(user);
    expect(screen.getByText("4 nights · 5 days")).toBeTruthy();
    expect(screen.getByText("All 4 nights are planned.")).toBeTruthy();
    const nights = screen.getByRole("group", { name: "nights in Naran" });
    expect(within(nights).getByRole("status").textContent).toBe("2");

    await user.click(btn("Increase nights in Naran"));
    expect(screen.getByText(/5 of 4 nights planned\. 1 too many\./)).toBeTruthy();
    await next(user);
    expect(screen.getAllByText(/must be split across destinations/).length).toBeGreaterThan(0);
    await user.click(btn("Split evenly"));
    expect(screen.getByText("All 4 nights are planned.")).toBeTruthy();
  });

  it("rejects a return date before the departure date and a past departure", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep2(user);
    await fillTravel(user, "2027-05-09");
    await next(user);
    expect(screen.getAllByText(/return date cannot be before/i).length).toBeGreaterThan(0);
    setDate("Departure date", "2027-04-01");
    setDate("Return date", "2027-04-05");
    expect(screen.getAllByText(/cannot be in the past/i).length).toBeGreaterThan(0);
  });

  it("changing dates re-splits nights automatically so the plan never silently breaks", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep2(user);
    await fillTravel(user);
    setDate("Return date", "2027-05-16");
    expect(screen.getByText("All 6 nights are planned.")).toBeTruthy();
  });

  it("counts children as travellers", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep2(user);
    await user.click(btn("Increase children"));
    expect(screen.getByText(/Total travellers:/).textContent).toContain("3");
    expect(btn("Decrease adults").hasAttribute("disabled")).toBe(false);
  });
});

async function toStep3(user: ReturnType<typeof userEvent.setup>) {
  await toStep2(user);
  await fillTravel(user);
  await next(user);
}

describe("step 3: accommodation", () => {
  it("lists hotels only for destinations with nights, defaults to enough rooms, and shows capacity", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    expect(screen.getByRole("heading", { name: /Where would you like to stay/ })).toBeTruthy();
    expect(screen.getByText("Naran Inn")).toBeTruthy();
    expect(screen.getAllByText(/We do not have hotels listed in Hunza yet/)).toHaveLength(1);
    expect(screen.getAllByText(/I will arrange my own stay/)).toHaveLength(2);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    expect(screen.getByText(/Rooms at Naran Inn/)).toBeTruthy();
    expect(screen.getByText(/Your rooms sleep/).textContent).toContain("2 of 2 travellers");
  });

  it("warns immediately when the rooms are too small and blocks Continue; fixing it unblocks", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    await user.click(btn("Decrease Double rooms")); // removes the only room => stay dropped
    expect(screen.queryByText(/Rooms at Naran Inn/)).toBeNull();
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    await user.click(btn("Increase Family rooms"));
    await user.click(btn("Decrease Double rooms")); // now 1 family room: sleeps 4 for 2 travellers => fine
    expect(screen.getByText(/Your rooms sleep/).textContent).toContain("4 of 2 travellers");
    await user.click(btn("Increase Double rooms"));
    await user.click(btn("Increase Double rooms")); // 1 family + 2 doubles = 3 rooms for 2 travellers
    expect(screen.getAllByText(/You have chosen 3 rooms for 2 travellers/).length).toBeGreaterThan(0);
    await next(user);
    expect(screen.queryByRole("heading", { name: /How would you like to travel/ })).toBeNull();
  });

  it("allows skipping accommodation entirely", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await next(user);
    expect(screen.getByRole("heading", { name: /How would you like to travel/ })).toBeTruthy();
  });
});

describe("step 4: transport", () => {
  async function toStep4(user: ReturnType<typeof userEvent.setup>) { await toStep3(user); await next(user); }

  it("shows capacity, luggage and the rate; offers pricing options and a vehicle count", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep4(user);
    expect(screen.getByText(/Seats 6 · 4 bags/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /^.*SUV/ }));
    expect(screen.getByText(/SUV: how should it be priced/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Per day/ }).hasAttribute("checked") || (screen.getByRole("radio", { name: /Per day/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Carries 6 of 2 travellers/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /Per kilometre/ }));
    expect(screen.getByText(/charged per kilometre/i)).toBeTruthy();
    expect(screen.getAllByText(/not included in the estimate total/).length).toBeGreaterThan(0);
  });

  it("price-on-request vehicles say so and there is no pricing choice to make", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep4(user);
    await user.click(screen.getByRole("radio", { name: /Land Cruiser/ }));
    expect(screen.getAllByText(/priced on request/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/how should it be priced/)).not.toBeNull();
    expect(screen.queryByRole("radio", { name: /Per day/ })).toBeNull();
  });
});

describe("step 5: services", () => {
  async function toStep5(user: ReturnType<typeof userEvent.setup>) { await toStep3(user); await next(user); await next(user); }

  it("offers destination-specific services only if the destination is on the trip, with sensible default quantities", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep5(user);
    expect(screen.getByText("Breakfast")).toBeTruthy();
    expect(screen.getByText("Hunza safari")).toBeTruthy(); // Hunza is on this trip
    await user.click(screen.getByRole("checkbox", { name: /Breakfast/ }));
    expect(within(screen.getByRole("group", { name: "Breakfast quantity" })).getByRole("status").textContent).toBe("5"); // 5 trip days
    await user.click(btn("Increase Breakfast quantity"));
    expect(within(screen.getByRole("group", { name: "Breakfast quantity" })).getByRole("status").textContent).toBe("5"); // capped at trip days
  });
});

async function toReview(user: ReturnType<typeof userEvent.setup>) {
  await toStep3(user);
  await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
  await next(user); // transport
  await user.click(screen.getByRole("radio", { name: /^.*SUV/ }));
  await next(user); // services
  await user.click(screen.getByRole("checkbox", { name: /Breakfast/ }));
  await next(user); // review
}

describe("steps 6 to 8: review, itinerary, estimate, submit", () => {
  it("review lists every selection with Edit buttons that go back to the right screen", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toReview(user);
    expect(screen.getByRole("heading", { name: "Review your trip" })).toBeTruthy();
    expect(screen.getByText(/Lahore → Naran → Hunza → Lahore/)).toBeTruthy();
    expect(screen.getByText(/Hunza: Hunza|Hunza: /, { exact: false })).toBeTruthy();
    expect(screen.getByText(/Naran: Naran Inn/)).toBeTruthy();
    expect(screen.getByText(/1 × SUV/)).toBeTruthy();
    await user.click(btn("Edit transport"));
    expect(screen.getByRole("heading", { name: /How would you like to travel/ })).toBeTruthy();
  });

  it("generates the itinerary via the server, labelled as suggested and not confirmed", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toReview(user);
    await next(user, "Generate my itinerary");
    await waitFor(() => expect(screen.getByRole("heading", { name: /Your suggested itinerary/ })).toBeTruthy());
    expect(previewAction).toHaveBeenCalledTimes(1);
    const sent = previewAction.mock.calls[0][0] as TripPlan;
    expect(sent.stops.map((s) => s.nights)).toEqual([2, 2]);
    expect(screen.getByText(/Suggested plan, not a confirmed booking/)).toBeTruthy();
    expect(screen.getAllByText(/^Day \d$/).length + screen.getAllByText(/Day \d/).length).toBeGreaterThan(4);
    expect(screen.getByText(/Travel from Naran to Hunza/)).toBeTruthy();
    expect(screen.getAllByText(/Naran Inn \(1 room, to be confirmed\)/).length).toBe(2); // both nights in Naran
    expect(document.body.textContent).not.toMatch(/\b\d{1,2}:\d{2}\b/); // no invented times
  });

  it("shows the server's estimate: subtotals, total, per person, and that it is an estimate", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toReview(user);
    await next(user, "Generate my itinerary");
    await next(user, "See my estimate");
    await waitFor(() => expect(screen.getByRole("heading", { name: /Your estimated cost/ })).toBeTruthy());
    const table = screen.getByRole("table");
    // 2 nights Naran (1 double room) = 2,000,000; SUV 5 days = 10,000,000; breakfast 2 travellers x 5 = 800,000 (minor units)
    expect(within(table).getByText(/Accommodation subtotal/)).toBeTruthy();
    expect(within(table).getByText(/Transportation subtotal/)).toBeTruthy();
    expect(within(table).getByText(/Meals subtotal/)).toBeTruthy();
    // Hand-calculated from the fixture (minor units / 100): hotel 2 nights x 10,000; SUV 5 days x 20,000; breakfast 2 people x 5 x 800.
    const rowText = (label: RegExp) => within(table).getByText(label).closest("tr")!.textContent!;
    expect(rowText(/Accommodation subtotal/)).toContain("20,000");
    expect(rowText(/Transportation subtotal/)).toContain("100,000");
    expect(rowText(/Meals subtotal/)).toContain("8,000");
    expect(rowText(/^Estimated total$/)).toContain("128,000");
    expect(screen.getByText(/About .*64,000.* per person \(2 travellers\)/)).toBeTruthy();
    expect(screen.getByText(/not a confirmed price or quotation/)).toBeTruthy();
  });

  it("does not call the server again when going back and forward with nothing changed, but does after a change", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toReview(user);
    await next(user, "Generate my itinerary");
    await user.click(btn("Back"));
    await next(user, "Generate my itinerary");
    expect(previewAction).toHaveBeenCalledTimes(1);
    await user.click(btn("Back")); // from the itinerary to the review
    await user.click(btn("Edit services"));
    await user.click(screen.getByRole("checkbox", { name: /Hunza safari/ }));
    await next(user);
    await next(user, "Generate my itinerary");
    await waitFor(() => expect(previewAction).toHaveBeenCalledTimes(2));
  });

  async function toEstimate(user: ReturnType<typeof userEvent.setup>, wa: string | null = "0300 1234567") {
    renderPlanner(wa);
    await toReview(user);
    await next(user, "Generate my itinerary");
    await next(user, "See my estimate");
    await waitFor(() => screen.getByRole("heading", { name: /Your estimated cost/ }));
  }

  it("submits the plan with the contact details and an idempotency key, then shows the reference", async () => {
    const user = userEvent.setup();
    await toEstimate(user);
    await user.type(screen.getByLabelText(/Full name/), "Ayesha Khan");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Inquiry received" })).toBeTruthy());
    expect(submitAction).toHaveBeenCalledTimes(1);
    const sent = submitAction.mock.calls[0][0];
    expect(sent).toMatchObject({ fullName: "Ayesha Khan", phone: "0300 1234567", website: "" });
    expect(sent.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent.plan.stops).toHaveLength(2);
    expect(Object.keys(sent)).not.toContain("estimatedTotalMinor"); // the browser never sends a price
    expect(screen.getByText("MTT-C-2705-ABC234")).toBeTruthy();
    expect(screen.getByText(/not a confirmed booking/)).toBeTruthy();
    const wa = screen.getByRole("link", { name: "Request a quotation on WhatsApp" }).getAttribute("href")!;
    expect(wa.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(decodeURIComponent(wa)).toContain("Reference: MTT-C-2705-ABC234");
    expect(decodeURIComponent(wa)).toContain("request a quotation");
  });

  it("shows server field errors next to the fields and keeps what the customer typed", async () => {
    submitAction.mockResolvedValueOnce({ ok: false, error: "Please check the highlighted fields.", code: "VALIDATION", fieldErrors: { phone: ["Enter a valid phone number"], fullName: ["Enter your full name"] } });
    const user = userEvent.setup();
    await toEstimate(user);
    await user.type(screen.getByLabelText(/Phone number/), "12");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => expect(screen.getAllByText("Enter a valid phone number").length).toBeGreaterThan(0));
    expect(screen.getByText("Enter your full name")).toBeTruthy();
    expect((screen.getByLabelText(/Phone number/) as HTMLInputElement).value).toBe("12");
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("reuses the same idempotency key when the customer retries after an error", async () => {
    submitAction.mockResolvedValueOnce({ ok: false, error: "Something went wrong. Please try again.", code: "INTERNAL" });
    const user = userEvent.setup();
    await toEstimate(user);
    await user.type(screen.getByLabelText(/Full name/), "Ayesha Khan");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => screen.getByText("Something went wrong. Please try again."));
    await user.click(btn("Send Inquiry"));
    await waitFor(() => screen.getByRole("heading", { name: "Inquiry received" }));
    expect(submitAction.mock.calls[1][0].idempotencyKey).toBe(submitAction.mock.calls[0][0].idempotencyKey);
  });

  it("WhatsApp: pre-submit link carries the plan and the estimate, opens in a new tab, and never claims confirmation; hidden when no number is configured", async () => {
    const user = userEvent.setup();
    await toEstimate(user);
    const link = screen.getByRole("link", { name: "Send plan on WhatsApp" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    const text = decodeURIComponent(link.getAttribute("href")!.split("?text=")[1]);
    expect(text).toContain("Route: Lahore > Naran > Hunza");
    expect(text).toContain("Stay in Naran: Naran Inn");
    expect(text).toContain("Transport: 1 x SUV");
    expect(text).toContain("Estimated total (not final)");
    expect(text).not.toMatch(/confirmed\b(?! by)/i);
    expect(submitAction).not.toHaveBeenCalled(); // opening WhatsApp saves nothing
    cleanup();
    await toEstimate(userEvent.setup(), null);
    expect(screen.queryByRole("link", { name: /WhatsApp/ })).toBeNull();
    expect(btn("Send Inquiry")).toBeTruthy();
  });

  it("the hidden honeypot field is passed through to the server when a bot fills it", async () => {
    const user = userEvent.setup();
    await toEstimate(user);
    fireEvent.change(document.querySelector('input[name="website"]')!, { target: { value: "http://spam" } });
    await user.type(screen.getByLabelText(/Full name/), "Bot Name");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => expect(submitAction).toHaveBeenCalled());
    expect(submitAction.mock.calls[0][0].website).toBe("http://spam");
  });

  it("'Plan another trip' resets everything", async () => {
    const user = userEvent.setup();
    await toEstimate(user);
    await user.type(screen.getByLabelText(/Full name/), "Ayesha Khan");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => screen.getByRole("heading", { name: "Inquiry received" }));
    await user.click(btn("Plan another trip"));
    expect(screen.getByRole("heading", { name: /Where would you like to go/ })).toBeTruthy();
    expect(btn("Add Naran").getAttribute("aria-pressed")).toBe("false");
  });

  it("a server rejection while generating the itinerary is shown, and the customer is sent to the screen that needs fixing", async () => {
    previewAction.mockResolvedValueOnce({ ok: false, error: "That hotel is no longer available. Please choose another.", code: "VALIDATION", fieldErrors: { _step: ["3"] } });
    const user = userEvent.setup();
    renderPlanner();
    await toReview(user);
    await next(user, "Generate my itinerary");
    await waitFor(() => screen.getByRole("heading", { name: /Where would you like to stay/ }));
    expect(screen.getByText("That hotel is no longer available. Please choose another.")).toBeTruthy();
  });

  it("stepper only lets the customer jump back to steps they have reached", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    expect(screen.getByRole("button", { name: /Step 1: Destinations/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: /Step 6: Review/ }).hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: /Step 1: Destinations/ }));
    expect(screen.getByRole("heading", { name: /Where would you like to go/ })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Part 07: live price, fees/discounts/taxes on the estimate, discount codes, duplicate protection
// ---------------------------------------------------------------------------------------------------------------
const rule = (over: Partial<Adjustment>): Adjustment => ({
  id: "r1", name: "Rule", kind: "tax", calc: "percent", percentBp: 1600, amountMinor: null, currency: null, per: "trip",
  appliesTo: ["accommodation", "transport", "meals", "services"], seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: 0, ...over,
});

async function toEstimateScreen(user: ReturnType<typeof userEvent.setup>) {
  renderPlanner();
  await toReview(user);
  await next(user, "Generate my itinerary");
  await next(user, "See my estimate");
  await waitFor(() => screen.getByRole("heading", { name: /Your estimated cost/ }));
}

describe("live estimate (prices update as the customer chooses)", () => {
  it("is not shown before the trip is valid, and not at all on the first two steps", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByLabelText("Estimated cost so far")).toBeNull(); // nothing chosen yet, so nothing priced
    expect(estimateAction).toHaveBeenCalled(); // asked, but the answer had no prices, so no bar
  });

  it("appears when something priced is chosen, comes from the server, and follows changes", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    const bar = await screen.findByLabelText("Estimated cost so far");
    await waitFor(() => expect(bar.textContent).toContain("20,000")); // 1 double room x 2 nights x 10,000
    expect(bar.textContent).toMatch(/About .*10,000.* per person/);
    const sent = estimateAction.mock.calls.at(-1)![0] as TripPlan;
    expect(Object.keys(sent)).not.toContain("grandTotalMinor"); // the browser sends choices, never prices

    await user.click(btn("Increase Family rooms")); // + 1 family room: 2 x 18,000 = 36,000 more
    await waitFor(() => expect(screen.getByLabelText("Estimated cost so far").textContent).toContain("56,000"));
  });

  it("includes configured taxes and says final price is confirmed by the team", async () => {
    rules = [rule({ name: "GST", kind: "tax", percentBp: 1600 })];
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    const bar = await screen.findByLabelText("Estimated cost so far");
    await waitFor(() => expect(bar.textContent).toContain("23,200")); // 20,000 + 16%
    expect(bar.textContent).toMatch(/Final price confirmed by our team/);
  });

  it("stays hidden while the plan has errors (no server call for an invalid plan)", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    await screen.findByLabelText("Estimated cost so far");
    estimateAction.mockClear();
    await user.click(btn("Increase Double rooms")); // 2 double rooms for 2 travellers: valid. Third is not:
    await user.click(btn("Increase Double rooms"));
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByLabelText("Estimated cost so far")).toBeNull();
    expect(estimateAction.mock.calls.every((c) => validatePlan(c[0] as TripPlan, catalog, TODAY).length === 0)).toBe(true);
  });

  it("a rate-limited or failed live update never breaks the screen", async () => {
    estimateAction.mockResolvedValue({ ok: false, error: "Too many requests", code: "RATE_LIMITED" });
    const user = userEvent.setup();
    renderPlanner();
    await toStep3(user);
    await user.click(screen.getByRole("radio", { name: /Naran Inn/ }));
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByLabelText("Estimated cost so far")).toBeNull();
    expect(screen.getByText(/Rooms at Naran Inn/)).toBeTruthy();
  });
});

describe("estimate with fees, discounts and taxes", () => {
  it("shows each charge, discount and tax on its own line, then the grand total, all from the server", async () => {
    rules = [
      rule({ id: "f", name: "Booking fee", kind: "fee", calc: "fixed", percentBp: null, amountMinor: 20_000, currency: "PKR", per: "person" }),
      rule({ id: "d", name: "Early bird", kind: "discount", percentBp: 500 }),
      rule({ id: "t", name: "GST", kind: "tax", percentBp: 1600 }),
    ];
    const user = userEvent.setup();
    await toEstimateScreen(user);
    const table = screen.getByRole("table");
    const row = (label: RegExp) => within(table).getByText(label).closest("tr")!.textContent!;
    // base 12,800,000; fee 2 x 20,000 = 40,000; gross 12,840,000; discount 5% of base = 640,000; net 12,200,000; tax 16% = 1,952,000
    expect(row(/^Subtotal$/)).toContain("128,000");
    expect(row(/^Booking fee$/)).toMatch(/\+.*400/); // added: 2 travellers x 200
    expect(row(/^Early bird$/)).toMatch(/−.*6,400/); // taken off: 5% of 128,000
    expect(row(/^GST$/)).toContain("19,520");
    expect(row(/^Estimated total$/)).toContain("141,520"); // 12,200,000 + 1,952,000 = 14,152,000
    expect(screen.getByText(/About .*70,760.* per person/)).toBeTruthy();
    expect(within(table).getByText("Other charges")).toBeTruthy();
    expect(within(table).getByText("Discounts")).toBeTruthy();
    expect(within(table).getByText("Taxes")).toBeTruthy();
  });

  it("with no rules there are no extra sections", async () => {
    const user = userEvent.setup();
    await toEstimateScreen(user);
    const table = screen.getByRole("table");
    expect(within(table).queryByText("Other charges")).toBeNull();
    expect(within(table).queryByText("Discounts")).toBeNull();
    expect(within(table).queryByText("Taxes")).toBeNull();
    expect(within(table).queryByText(/^Subtotal$/)).toBeNull();
  });
});

describe("discount codes", () => {
  const promo = () => rule({ id: "p", name: "Welcome 10%", kind: "discount", percentBp: 1000, code: "WELCOME10" });

  it("an unknown code is refused with a message and leaves the estimate untouched", async () => {
    rules = [promo()];
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.type(screen.getByLabelText(/Discount code/), "NOPE");
    await user.click(btn("Apply"));
    await waitFor(() => expect(screen.getByText("That discount code is not valid for this trip.")).toBeTruthy());
    expect(within(screen.getByRole("table")).getByText(/^Estimated total$/).closest("tr")!.textContent).toContain("128,000");
    expect(within(screen.getByRole("table")).queryByText("Discounts")).toBeNull();
  });

  it("a valid code (any case) applies the discount, shows it, and is sent with the inquiry", async () => {
    rules = [promo()];
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.type(screen.getByLabelText(/Discount code/), " welcome10 ");
    await user.click(btn("Apply"));
    await waitFor(() => expect(screen.getByText(/applied\./)).toBeTruthy());
    const table = screen.getByRole("table");
    expect(within(table).getByText("Welcome 10%").closest("tr")!.textContent).toContain("12,800"); // 10% of 128,000
    expect(within(table).getByText(/^Estimated total$/).closest("tr")!.textContent).toContain("115,200");
    expect(within(table).getByText(/discount code/)).toBeTruthy();

    await user.type(screen.getByLabelText(/Full name/), "Ayesha Khan");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => expect(submitAction).toHaveBeenCalled());
    expect(submitAction.mock.calls[0][0]).toMatchObject({ discountCode: "welcome10" });
    expect(Object.keys(submitAction.mock.calls[0][0])).not.toContain("discountMinor"); // the client never sends an amount
  });

  it("removing the code takes the discount off again; the WhatsApp message carries the code while applied", async () => {
    rules = [promo()];
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.type(screen.getByLabelText(/Discount code/), "WELCOME10");
    await user.click(btn("Apply"));
    await waitFor(() => screen.getByText(/applied\./));
    const wa = () => decodeURIComponent(screen.getByRole("link", { name: "Send plan on WhatsApp" }).getAttribute("href")!.split("?text=")[1]);
    expect(wa()).toContain("Discount code: WELCOME10");
    await user.click(btn("Remove"));
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Discounts")).toBeNull());
    expect(wa()).not.toContain("Discount code");
    expect((screen.getByLabelText(/Discount code/) as HTMLInputElement).value).toBe("");
  });

  it("asks for a code before applying, and Enter applies instead of submitting the inquiry", async () => {
    rules = [promo()];
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.click(btn("Apply"));
    expect(screen.getByText("Enter a discount code first.")).toBeTruthy();
    await user.type(screen.getByLabelText(/Discount code/), "WELCOME10{Enter}");
    await waitFor(() => screen.getByText(/applied\./));
    expect(submitAction).not.toHaveBeenCalled();
  });

  it("if the trip changes so the code no longer applies, the customer is told instead of silently losing the discount", async () => {
    rules = [{ ...promo(), validTo: "2027-05-12" }]; // valid for departures up to 12 May
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.type(screen.getByLabelText(/Discount code/), "WELCOME10");
    await user.click(btn("Apply"));
    await waitFor(() => screen.getByText(/applied\./));
    await user.click(btn("Back")); await user.click(btn("Back")); // to the review
    await user.click(btn("Edit dates & travellers"));
    setDate("Departure date", "2027-05-20"); setDate("Return date", "2027-05-24");
    for (let i = 0; i < 4; i++) await next(user); // through to the review
    await next(user, "Generate my itinerary");
    await next(user, "See my estimate");
    await waitFor(() => screen.getByText("Your discount code no longer applies to this trip."));
    expect(within(screen.getByRole("table")).queryByText("Discounts")).toBeNull();
  });
});

describe("duplicate submissions", () => {
  it("shows the friendly message when the same trip is already open for this customer, and keeps the form filled in", async () => {
    submitAction.mockResolvedValueOnce({ ok: false, error: "We already have an open inquiry for this trip from this phone number. Our team will contact you soon. To change it, please call or message us.", code: "CONFLICT" });
    const user = userEvent.setup();
    await toEstimateScreen(user);
    await user.type(screen.getByLabelText(/Full name/), "Ayesha Khan");
    await user.type(screen.getByLabelText(/Phone number/), "0300 1234567");
    await user.click(btn("Send Inquiry"));
    await waitFor(() => expect(screen.getByText(/already have an open inquiry for this trip/)).toBeTruthy());
    expect((screen.getByLabelText(/Full name/) as HTMLInputElement).value).toBe("Ayesha Khan");
    expect(screen.queryByRole("heading", { name: "Inquiry received" })).toBeNull();
  });
});
