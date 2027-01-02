/**
 * Operavia motion tokens — one easing/spring language for CSS and Motion.
 *
 * Chosen after reviewing Motion, NumberFlow, dnd kit, Liquid Glass React,
 * Animate UI, Magic UI, React Bits and Bézier Easing (2026-12-29, see
 * docs/design/ANIMATION_LIBRARIES.md). The Bézier curves below are the
 * fine-tuned values; CSS mirrors them as --ease-* custom properties in
 * app/globals.css, so a curve is changed in exactly these two places.
 */

/** Fast start, long gentle settle. Entrances, hovers, layout shifts. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Symmetric ease for elements that enter and leave the same way. */
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

/** Slight overshoot for press/release feedback only — never for layout. */
export const EASE_PRESS = [0.34, 1.4, 0.64, 1] as const;

export const DURATION = {
  press: 0.16,
  hover: 0.18,
  reveal: 0.55,
} as const;

/** Active nav capsule: stiff enough to feel attached, damped to not wobble. */
export const SPRING_NAV = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.9,
} as const;

/** Card/panel entrance: soft settle, no visible bounce in a work tool. */
export const SPRING_REVEAL = {
  type: "spring",
  stiffness: 170,
  damping: 26,
  mass: 1,
} as const;
