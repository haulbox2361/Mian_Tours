import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
const root = css.slice(css.indexOf(":root"), css.indexOf("}", css.indexOf(":root")));
const tokens: Record<string, string> = {};
for (const m of root.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[m[1]] = m[2].toLowerCase();

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(tokens[a]), luminance(tokens[b])].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("design tokens", () => {
  it("defines every token the components rely on", () => {
    for (const k of ["background", "surface", "surface-alt", "surface-warm", "border", "foreground", "muted", "subtle",
      "brand", "brand-hover", "brand-soft", "on-brand", "accent", "accent-soft", "on-accent",
      "control-border", "success", "success-soft", "warning", "warning-soft", "danger", "danger-soft", "info", "info-soft"]) {
      expect(tokens[k], `missing --${k}`).toBeDefined();
    }
  });

  it("uses the logo palette: navy base, white text, gold brand", () => {
    expect(tokens.background).toBe("#232a35");
    expect(tokens.foreground).toBe("#ffffff");
    expect(tokens.brand).toBe("#d69b3f");
  });

  // WCAG 2.1: 4.5:1 for normal text, 3:1 for UI components / focus indicators.
  const textPairs: [string, string][] = [
    ["foreground", "background"], ["foreground", "surface-alt"], ["foreground", "surface-warm"],
    ["muted", "background"], ["muted", "surface-alt"], ["muted", "surface-warm"],
    ["subtle", "background"], ["subtle", "surface-alt"],
    ["on-brand", "brand"], ["on-brand", "brand-hover"], ["brand", "background"], ["brand", "brand-soft"],
    ["on-accent", "accent"], ["accent", "background"], ["accent", "accent-soft"],
    ["success", "success-soft"], ["warning", "warning-soft"], ["danger", "danger-soft"], ["info", "info-soft"],
    ["danger", "background"], ["background", "danger"],
  ];
  it.each(textPairs)("text contrast %s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("focus ring (brand) is at least 3:1 against white", () => {
    expect(contrast("brand", "background")).toBeGreaterThanOrEqual(3);
  });

  it("form field and secondary button borders are at least 3:1 against white (WCAG 1.4.11)", () => {
    expect(contrast("control-border", "background")).toBeGreaterThanOrEqual(3);
  });
});
