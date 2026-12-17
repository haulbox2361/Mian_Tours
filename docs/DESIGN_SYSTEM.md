# Design System

Apple-inspired: bright, minimal, spacious, premium. Never copy another site; reuse components, never style pages one-off.

## Colour (tokens in `src/app/globals.css`)
| Token | Value | Use |
|---|---|---|
| `background` / `surface` | #ffffff | Page and cards |
| `surface-alt` | #f5f5f7 | Secondary background (light grey) |
| `surface-warm` | #fafaf8 | Off-white section bands |
| `foreground` | #1d1d1f | Main text (deep charcoal) |
| `muted` / `subtle` | #5f6368 / #6a6e74 | Secondary text / placeholders |
| `brand` (+ `-hover`, `-soft`) | #1f4d3a | Primary accent: deep forest green |
| `accent` (+ `-soft`) | #46688c | Secondary accent: muted blue |
| `control-border` | #8a8a90 | Form fields, secondary buttons (3:1) |
| `success` `warning` `danger` `info` (+ `-soft`) | see CSS | Statuses |

All text pairs are verified at 4.5:1 or better by `tests/design-tokens.test.ts`. Add a pair there when adding a colour.
`--brand` and `--accent` can be overridden at runtime from Company Settings.

## Typography
Inter Variable (self-hosted). Utilities: `text-display`, `text-h1`, `text-h2`, `text-h3`, `text-lead`; body is 16px. Headings use tight negative tracking and `font-semibold`.

## Shape and motion
Radii `sm 8 / md 12 / lg 20 / xl 28`. Shadows `sm / md / lg` are subtle. Transitions 150-300ms with `--ease-out`; buttons press to 98%. `prefers-reduced-motion` disables animation.

## Breakpoints (Tailwind defaults)
`sm 640`, `md 768`, `lg 1024` (inline navigation starts), `xl 1280`. Design mobile-first.

## Components
Import from `@/components/ui`. Prefer these over raw elements:
`Button`, `ButtonLink`, `Input`, `Textarea`, `Select`, `Field` (always wrap form controls in it), `Card`, `Badge`, `StatusBadge`, `Table`, `Modal`, `Dropdown`, `Spinner`, `Skeleton`, `EmptyState`, `ErrorState`, `Container`, `Section`, `SectionHeading`.
Site: `Logo`, `SiteHeader` in `@/components/site`. Navigation items come from `getNavItems()` in `src/lib/navigation.ts`.

Rules
- Statuses are always rendered with `StatusBadge`, so lists and detail pages agree.
- Use `<Button type="submit">` explicitly for form submits (buttons default to `type="button"`).
- Tables must be inside `Table` (own horizontal scroll) and have a `caption`.
- Avoid: heavy gradients, many colours, dense layouts, decorative animation.

## Review page
`/design-system` shows everything. Hidden in production unless built with `ENABLE_DESIGN_GALLERY=true`.
