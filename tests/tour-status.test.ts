import { describe, expect, it } from "vitest";
import { BOOKING_TRANSITIONS, canTransition, effectiveTourStatus, inclusiveDays, isReservable, seatsRemaining, todayInPakistan } from "@/lib/tour-status";

describe("seat arithmetic", () => {
  it("remaining never goes negative", () => {
    expect(seatsRemaining(20, 5)).toBe(15);
    expect(seatsRemaining(20, 20)).toBe(0);
    expect(seatsRemaining(20, 25)).toBe(0);
  });
});

describe("effectiveTourStatus", () => {
  it("is Booking Open below the almost-full threshold", () => {
    expect(effectiveTourStatus("booking_open", 20, 0)).toBe("booking_open");
    expect(effectiveTourStatus("booking_open", 20, 16)).toBe("booking_open"); // 80%
  });
  it("is Almost Full from 85% (default) and respects a custom threshold", () => {
    expect(effectiveTourStatus("booking_open", 20, 17)).toBe("almost_full"); // exactly 85%
    expect(effectiveTourStatus("booking_open", 20, 19)).toBe("almost_full");
    expect(effectiveTourStatus("booking_open", 20, 12, 60)).toBe("almost_full");
    expect(effectiveTourStatus("booking_open", 20, 11, 60)).toBe("booking_open");
  });
  it("is Fully Booked at capacity", () => {
    expect(effectiveTourStatus("booking_open", 20, 20)).toBe("fully_booked");
    expect(effectiveTourStatus("almost_full", 1, 1)).toBe("fully_booked");
  });
  it("re-opens when seats free up or capacity grows (stored fully_booked is derived, not sticky)", () => {
    expect(effectiveTourStatus("fully_booked", 20, 10)).toBe("booking_open");
    expect(effectiveTourStatus("fully_booked", 30, 20)).toBe("booking_open");
  });
  it("never overrides admin-set statuses", () => {
    for (const s of ["draft", "departure_confirmed", "cancelled", "completed"]) expect(effectiveTourStatus(s, 20, 20)).toBe(s);
  });
});

describe("isReservable", () => {
  const base = { remaining: 5, departureDate: "2030-01-10", today: "2030-01-01" };
  it("allows open, almost full and departure-confirmed tours that still have seats", () => {
    for (const effectiveStatus of ["booking_open", "almost_full", "departure_confirmed"]) expect(isReservable({ ...base, effectiveStatus })).toBe(true);
  });
  it("blocks draft, fully booked, cancelled, completed", () => {
    for (const effectiveStatus of ["draft", "fully_booked", "cancelled", "completed"]) expect(isReservable({ ...base, effectiveStatus })).toBe(false);
  });
  it("blocks when no seats remain or the departure date has passed; allows the departure day itself", () => {
    expect(isReservable({ ...base, effectiveStatus: "booking_open", remaining: 0 })).toBe(false);
    expect(isReservable({ ...base, effectiveStatus: "booking_open", departureDate: "2029-12-31" })).toBe(false);
    expect(isReservable({ ...base, effectiveStatus: "booking_open", departureDate: "2030-01-01" })).toBe(true);
  });
});

describe("dates", () => {
  it("counts days inclusively", () => {
    expect(inclusiveDays("2027-06-12", "2027-06-12")).toBe(1);
    expect(inclusiveDays("2027-06-12", "2027-06-15")).toBe(4);
    expect(inclusiveDays("2027-12-30", "2028-01-02")).toBe(4);
    expect(inclusiveDays("2028-02-27", "2028-03-01")).toBe(4); // leap year
  });
  it("uses Pakistan time (UTC+5) for 'today'", () => {
    expect(todayInPakistan(new Date("2030-01-01T18:59:00Z"))).toBe("2030-01-01");
    expect(todayInPakistan(new Date("2030-01-01T19:00:00Z"))).toBe("2030-01-02");
  });
});

describe("booking status machine", () => {
  it("allows the normal path and cancellation", () => {
    expect(canTransition("pending", "contacted")).toBe(true);
    expect(canTransition("contacted", "confirmed")).toBe(true);
    expect(canTransition("pending", "confirmed")).toBe(true);
    expect(canTransition("confirmed", "completed")).toBe(true);
    expect(canTransition("confirmed", "cancelled")).toBe(true);
  });
  it("treats cancelled and completed as final so history is preserved", () => {
    expect(BOOKING_TRANSITIONS.cancelled).toEqual([]);
    expect(BOOKING_TRANSITIONS.completed).toEqual([]);
    expect(canTransition("cancelled", "confirmed")).toBe(false);
    expect(canTransition("completed", "pending")).toBe(false);
  });
  it("does not allow confirmed bookings to quietly go back to pending, or unknown states", () => {
    expect(canTransition("confirmed", "pending")).toBe(false);
    expect(canTransition("nonsense", "confirmed")).toBe(false);
  });
});
