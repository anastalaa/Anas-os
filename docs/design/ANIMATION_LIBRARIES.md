# Animation libraries — decision record (2026-12-29)

Reviewed eight UI animation libraries against the actual Operavia stack
(Next.js 16, React 19, no Tailwind, no shadcn, custom liquid-glass CSS).
Installing all eight would duplicate engines and import component systems
built for a stack this project does not use. Two were adopted, three were
used as patterns, three were deferred with a named trigger.

| Library | Verdict | Why |
| --- | --- | --- |
| Motion (`motiondivision/motion`, MIT) | **Adopted** `motion@15.0.3` | The engine: springs + layout animation. Powers the workspace-nav active capsule (`layoutId` + `SPRING_NAV`) and home reveals. `MotionConfig reducedMotion="user"` everywhere it runs. |
| NumberFlow (`barvian/number-flow`, MIT) | **Adopted** `@number-flow/react@0.6.2` | Digit-rolling numbers, respects `prefers-reduced-motion`. Used where a number actually changes: recipe total / per-serving cost while scaling servings. |
| Bézier Easing (`gre/bezier-easing`) | Pattern only | A ~1 kB easing function; Motion and CSS already evaluate cubic-bézier. The value is the tuned curves, kept as tokens in `lib/motion/tokens.ts` + `--ease-*` in `globals.css`. |
| React Bits (`DavidHDev/react-bits`, MIT + Commons Clause) | Pattern only | Copy-paste components assume Tailwind; Commons Clause forbids redistributing the components themselves. Its staggered text/card entrance is implemented natively in `components/motion/reveal.tsx`, text intact in the DOM. |
| Magic UI (`magicuidesign/magicui`, MIT core, Pro paid) | Pattern only | 150+ copy-paste components built on Tailwind + shadcn, neither present here. Micro-interaction feel (press scale, completion states) is native CSS/Motion instead. |
| Animate UI (`imskyleen/animate-ui`, MIT + Commons Clause) | Pattern only | Same Tailwind/shadcn assumption and Commons Clause. Toggle/button bounce becomes `--ease-press` overshoot on `:active` only. |
| dnd kit (`clauderic/dnd-kit`, MIT) | Deferred | Right tool for Tasks/Projects reordering, but there is no ordering column in the schema yet. Dragging without persistence would be fake. Trigger: a migration adding `sort_order` (+ RLS + offline-queue handling), then `@dnd-kit/react`. Note the new React adapter is pre-1.0 (0.5.x); pin exact. |
| Liquid Glass React (`rdev/liquid-glass-react`, MIT) | Deferred | True refraction is Chromium-only; Safari/Firefox get flat blur (README). Last commit June 2025, ~33 kB gz, known centering quirk. Operavia already has a liquid-glass CSS system with an opaque fallback. Trigger: a hero/marketing surface where Chromium refraction is worth it, never core navigation. |

## Easing language

- `--ease-out: cubic-bezier(0.22, 1, 0.36, 1)` — entrances, hovers, layout.
- `--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)` — symmetric enter/leave.
- `--ease-press: cubic-bezier(0.34, 1.4, 0.64, 1)` — press feedback only.
- Springs: nav capsule stiffness 420 / damping 34; reveals 170 / 26.
  Damping ratios are unit-tested (`lib/motion/tokens.test.ts`) so a future
  tweak cannot silently make the UI oscillate.
- Durations stay in the 160–550 ms band; every animation respects
  `prefers-reduced-motion`.
