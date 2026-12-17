import { describe, expect, it } from "vitest";
import { bpToInput, csvCell, formToRaw, mergeErrors, minorToInput, parseMoneyToMinor, parsePercentToBp, toCsv, type FieldDef } from "@/lib/admin-form";

describe("money and percent entry", () => {
  it("converts major units to minor units without floating point error", () => {
    expect(parseMoneyToMinor("1500")).toBe(150000);
    expect(parseMoneyToMinor("1,500.50")).toBe(150050);
    expect(parseMoneyToMinor("0.29")).toBe(29);
    expect(parseMoneyToMinor("19.99")).toBe(1999);
    expect(parseMoneyToMinor("1.1")).toBe(110);
  });
  it("rejects negatives, 3 decimals, text and absurd sizes", () => {
    for (const bad of ["-5", "1.234", "abc", "", "1e5", "12 000", "99999999999999999999"]) expect(parseMoneyToMinor(bad)).toBeNull();
  });
  it("round-trips for editing", () => {
    for (const minor of [0, 1, 29, 150000, 150050, 4_500_000]) expect(parseMoneyToMinor(minorToInput(minor))).toBe(minor);
    expect(minorToInput(150000)).toBe("1500");
    expect(minorToInput(150050)).toBe("1500.50");
    expect(minorToInput(null)).toBe("");
  });
  it("converts percentages to basis points", () => {
    expect(parsePercentToBp("16")).toBe(1600);
    expect(parsePercentToBp("7.5%")).toBe(750);
    expect(parsePercentToBp("0.01")).toBe(1);
    expect(parsePercentToBp("-1")).toBeNull();
    expect(parsePercentToBp("1.005")).toBeNull();
    expect(bpToInput(1600)).toBe("16");
    expect(bpToInput(750)).toBe("7.5");
  });
});

const fields: FieldDef[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "calc", label: "Calc", type: "select", required: true },
  { name: "pct", label: "Pct", type: "percent", required: true, showWhen: { field: "calc", in: ["percent"] } },
  { name: "amount", label: "Amount", type: "money", required: true, showWhen: { field: "calc", in: ["fixed"] } },
  { name: "groups", label: "Groups", type: "checkboxes" },
  { name: "tags", label: "Tags", type: "lines" },
  { name: "note", label: "Note", type: "textarea" },
  { name: "n", label: "N", type: "number" },
  { name: "on", label: "On", type: "checkbox" },
];
function fd(o: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}

describe("formToRaw", () => {
  it("converts typed fields and turns empty optional fields into null", () => {
    const { raw, errors } = formToRaw(fd({ name: " Peak ", calc: "percent", pct: "16", groups: ["meals", "services"], tags: "a\n\n b \r\nc", note: "", n: "12" }), fields);
    expect(errors).toEqual({});
    expect(raw).toEqual({ name: "Peak", calc: "percent", pct: 1600, groups: ["meals", "services"], tags: ["a", "b", "c"], note: null, n: 12, on: false });
  });
  it("ignores fields hidden by showWhen so stale values are never saved", () => {
    const { raw } = formToRaw(fd({ name: "x", calc: "percent", pct: "5", amount: "999" }), fields);
    expect(raw).not.toHaveProperty("amount");
    const fixed = formToRaw(fd({ name: "x", calc: "fixed", pct: "5", amount: "999" }), fields).raw;
    expect(fixed).toMatchObject({ amount: 99900 });
    expect(fixed).not.toHaveProperty("pct");
  });
  it("reports unparsable numbers per field", () => {
    const { errors } = formToRaw(fd({ name: "x", calc: "fixed", amount: "12.345", n: "1.5" }), fields);
    expect(errors.amount).toBeTruthy();
    expect(errors.n).toBeTruthy();
  });
  it("sends a missing required text as an empty string (the service then reports it), and checkboxes as booleans", () => {
    const { raw } = formToRaw(fd({ calc: "percent", on: "on" }), fields);
    expect(raw.name).toBe("");
    expect(raw.on).toBe(true);
    expect(raw.pct).toBeNull();
  });
  it("merges error sets", () => {
    expect(mergeErrors({ a: ["1"] }, { a: ["2"], b: ["3"] }, undefined)).toEqual({ a: ["1", "2"], b: ["3"] });
  });
});

describe("CSV export", () => {
  it("quotes cells and neutralises spreadsheet formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(\"http://evil\")")).toBe('"\'=HYPERLINK(""http://evil"")"');
    for (const f of ["=1+1", "+1", "-1", "@SUM(A1)"]) expect(csvCell(f).startsWith("'")).toBe(true);
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
    expect(toCsv([["a", "b"], [1, "x\ny"]])).toBe('a,b\r\n1,"x\ny"\r\n');
  });
});
