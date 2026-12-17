/**
 * WhatsApp click-to-chat helpers (wa.me links). Pure: no network, no database.
 * The business number always comes from Company Settings; nothing is hardcoded.
 * Opening a link only opens WhatsApp with a ready-typed message. It never saves, sends or confirms anything.
 */

export function normalizeWhatsappNumber(raw: string | null | undefined, defaultCountryCode = "92"): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = defaultCountryCode + d.slice(1); // local format, e.g. 0300... -> 92300...
  return d.length >= 8 && d.length <= 15 ? d : null;
}

/**
 * Makes free text safe to put in a message: no control characters, no lone surrogates (encodeURIComponent throws on
 * those), no bidirectional-override characters that could disguise text, tidy line breaks.
 */
export function cleanWhatsappText(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
    // lone surrogates (an emoji cut in half) become the replacement character instead of crashing the encoder
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Free text typed by a person, flattened to one line so it cannot fake extra lines ("Total: 1") inside a message. */
export const oneLine = (input: string | null | undefined): string => cleanWhatsappText(input ?? "").replace(/\s*\n\s*/g, " ").trim();

/**
 * Longest encoded message we put into a link. Very long links fail on some phones and in WhatsApp Web, so a long
 * message is shortened by dropping its lowest-priority lines; the closing line is always kept.
 */
export const MAX_ENCODED_MESSAGE_LENGTH = 3000;

export function fitWhatsappMessage(
  lines: readonly string[],
  opts: { closing?: string; moreNote?: string; maxEncoded?: number } = {},
): string {
  const max = opts.maxEncoded ?? MAX_ENCODED_MESSAGE_LENGTH;
  const clean = cleanWhatsappText(lines.join("\n"));
  const closing = opts.closing ? cleanWhatsappText(opts.closing) : "";
  const full = closing ? `${clean}\n${closing}` : clean;
  if (encodeURIComponent(full).length <= max) return full;
  const note = opts.moreNote ?? "(Message shortened. Full details are saved with us.)";
  const kept = clean.split("\n");
  while (kept.length > 1) {
    kept.pop();
    const candidate = [...kept, note, ...(closing ? [closing] : [])].join("\n");
    if (encodeURIComponent(candidate).length <= max) return candidate;
  }
  // A single enormous line: cut characters (by code point, so an emoji is never split).
  let text = Array.from(kept[0] ?? "");
  while (text.length > 0 && encodeURIComponent([text.join(""), note, closing].filter(Boolean).join("\n")).length > max) text = text.slice(0, Math.max(0, text.length - 20));
  return [text.join(""), note, closing].filter(Boolean).join("\n");
}

export function whatsappLink(raw: string | null | undefined, message?: string): string | null {
  const n = normalizeWhatsappNumber(raw);
  if (!n) return null;
  const text = message ? cleanWhatsappText(message) : "";
  return text ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : `https://wa.me/${n}`;
}
