# Operavia Liquid Glass Design System

Chosen direction (owner, 2026-12-25): a mix of three proposals rendered in
liquid glass.

- **Midnight Command** provides the structure: sidebar, command palette,
  KPI cards, priorities, AI approval queue, charts. This is the product
  skeleton and stays dense and fast.
- **Golden Hour Editorial** provides the warmth: Fraunces serif display
  moments ("Bonsoir.", "Recette du jour", "Ce soir"), terracotta and olive
  in the background orbs, agenda and culinary surfaces that feel like home.
- **Industrial Lab** provides the precision: JetBrains Mono labels with
  wide tracking, status stamps (PENDING, CRITICAL), and a system-log line
  for sync, RLS and audit state.

## Material: liquid glass

- Background is a deep ink gradient with four blurred color orbs: gold
  top-right, terracotta left, teal center, olive bottom. It is fixed so
  panels refract different colors as the page scrolls.
- Panels are translucent white gradients with a 1px light border, an inner
  top highlight (specular edge), a soft deep shadow, and
  `backdrop-filter: blur(22px) saturate(160%)`.
- Tinted variants carry meaning: amber for AI approval, olive for culinary,
  terracotta for family/evening. Tint is a wash, never a solid fill.
- The only opaque saturated element on a screen is the primary action
  (`.btn-gold`). Everything else is glass, so the eye lands on the action.

## Tokens

Defined in `app/globals.css`. Legacy names (`--surface`, `--border`,
`--accent`, `--muted`, `--danger`) keep working for module inline styles,
so the whole app restyles from the token values. New work should prefer the
utility classes: `.glass`, `.glass-panel`, `.glass-amber`, `.glass-olive`,
`.glass-terracotta`, `.btn-gold`, `.btn-glass`, `.chip`, `.eyebrow`,
`.mono-label`, `.stamp`, `.display-serif`, `.grotesk`, `.shell`.

## Typography

- Inter: interface text and controls.
- Fraunces: display greetings and editorial section titles. Warm, sparse,
  never for data.
- Space Grotesk: command headings and numerals (KPI values, costs).
- JetBrains Mono: eyebrows, labels, stamps, system status, payload previews.

Loaded with `next/font/google` in `app/layout.tsx` as CSS variables.

## Rules

- Text on glass must stay readable over any orb color. Body text is near
  white, secondary text is `--muted` (lightened for glass), and form fields
  sit on a darker translucent fill for contrast.
- Gold means action or alert. Terracotta stamps mean attention or pending.
  Olive means culinary/family warmth. Do not decorate with these colors.
- Motion is small: 160-180ms hover lift on cards and buttons, nothing that
  delays work. `prefers-reduced-motion` disables it.
- Mobile keeps the same material with lighter blur (16px) for scroll
  performance, larger radii trimmed, and bottom padding for a floating tab
  bar. Where `backdrop-filter` is unsupported, panels fall back to opaque
  ink so content never sits on raw orbs.
- Focus is always visible: 2px gold outline with offset.

## Rollout

1. Tokens, background, typography and utilities in `globals.css` +
   `layout.tsx` (restyles every module through legacy tokens).
2. Dashboard and workspace home use glass panels, serif display and gold
   primary action.
3. Next: module boards (Tasks, Projects, Notes, Documents, Culinary,
   Assistant, Members) adopt `.glass` cards, `.chip` metadata and `.stamp`
   states; sidebar shell with floating glass navigation; mobile bottom tab
   bar. Each module keeps its logic untouched; this is presentation only.
