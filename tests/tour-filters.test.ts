import { describe, expect, it } from "vitest";
import { seatsLabel, titleCase } from "@/lib/format";
import { parseTourSearch } from "@/lib/tour-filters";

describe("parseTourSearch", () => {
  it("returns no filters for an empty query", () => {
    expect(parseTourSearch({})).toEqual({ filters: {}, values: {}, active: false });
  });
  it("parses every supported filter", () => {
    const city = "3f2b8c1e-1234-4abc-9def-0123456789ab";
    const r = parseTourSearch({ destination: "naran", city, from: "2027-06-01", to: "2027-06-30", maxPrice: "50000", duration: "4-7", type: "family" });
    expect(r.filters).toEqual({ destinationSlug: "naran", departureCityId: city, from: "2027-06-01", to: "2027-06-30", maxPriceMinor: 5_000_000, minDays: 4, maxDays: 7, tourType: "family" });
    expect(r.active).toBe(true);
  });
  it("converts the budget to minor units exactly, including decimals", () => {
    expect(parseTourSearch({ maxPrice: "12345.67" }).filters.maxPriceMinor).toBe(1_234_567);
    expect(parseTourSearch({ maxPrice: "0.1" }).filters.maxPriceMinor).toBe(10);
  });
  it("handles open-ended duration and takes the first value of repeated params", () => {
    expect(parseTourSearch({ duration: "8+" }).filters).toEqual({ minDays: 8, maxDays: undefined });
    expect(parseTourSearch({ destination: ["hunza", "swat"] }).filters.destinationSlug).toBe("hunza");
  });
  it("ignores invalid or hostile values instead of failing", () => {
    const bad = parseTourSearch({ destination: "Naran; DROP TABLE", city: "not-a-uuid", from: "2027-13-45", to: "yesterday", maxPrice: "-5", duration: "forever", type: "spaceflight" });
    expect(bad).toEqual({ filters: {}, values: {}, active: false });
    expect(parseTourSearch({ maxPrice: "abc" }).active).toBe(false);
    expect(parseTourSearch({ maxPrice: "0" }).active).toBe(false);
    expect(parseTourSearch({ maxPrice: "1e9" }).active).toBe(false);
  });
  it("never throws on impossible dates", () => {
    for (const d of ["2027-13-45", "2027-02-31", "0000-00-00", "9999-99-99", "2027-1-1", "<script>"]) {
      expect(() => parseTourSearch({ from: d, to: d })).not.toThrow();
      expect(parseTourSearch({ from: d }).filters.from).toBeUndefined();
    }
  });
  it("drops an end date that is before the start date", () => {
    expect(parseTourSearch({ from: "2027-06-10", to: "2027-06-01" }).filters).toEqual({ from: "2027-06-10" });
  });
});

describe("seat wording", () => {
  it("is plain when there are plenty of seats, specific when few remain, and honest when none", () => {
    expect(seatsLabel(12, 20)).toBe("12 of 20 seats available");
    expect(seatsLabel(6, 20)).toBe("6 of 20 seats available");
    expect(seatsLabel(5, 20)).toBe("Only 5 seats left");
    expect(seatsLabel(1, 20)).toBe("Only 1 seat left");
    expect(seatsLabel(0, 20)).toBe("Fully booked");
  });
  it("title-cases enum values", () => { expect(titleCase("guest_house")).toBe("Guest House"); expect(titleCase("adventure")).toBe("Adventure"); });
});
