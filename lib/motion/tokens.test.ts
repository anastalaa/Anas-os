import { describe, expect, it } from "vitest";
import {
  DURATION,
  EASE_IN_OUT,
  EASE_OUT,
  EASE_PRESS,
  SPRING_NAV,
  SPRING_REVEAL,
} from "./tokens";

describe("motion tokens", () => {
  it("keeps bézier x control points inside [0, 1] so CSS accepts them", () => {
    for (const curve of [EASE_OUT, EASE_IN_OUT, EASE_PRESS]) {
      expect(curve).toHaveLength(4);
      expect(curve[0]).toBeGreaterThanOrEqual(0);
      expect(curve[0]).toBeLessThanOrEqual(1);
      expect(curve[2]).toBeGreaterThanOrEqual(0);
      expect(curve[2]).toBeLessThanOrEqual(1);
    }
  });

  it("only overshoots on the press curve, never on layout curves", () => {
    expect(EASE_OUT[1]).toBeLessThanOrEqual(1);
    expect(EASE_OUT[3]).toBeLessThanOrEqual(1);
    expect(EASE_PRESS[1]).toBeGreaterThan(1);
  });

  it("keeps springs damped enough to settle without oscillation in UI", () => {
    for (const spring of [SPRING_NAV, SPRING_REVEAL]) {
      const dampingRatio =
        spring.damping / (2 * Math.sqrt(spring.stiffness * spring.mass));
      expect(dampingRatio).toBeGreaterThan(0.7);
      expect(dampingRatio).toBeLessThan(1.1);
    }
  });

  it("keeps interaction durations inside the 100–600ms band", () => {
    for (const seconds of Object.values(DURATION)) {
      expect(seconds).toBeGreaterThanOrEqual(0.1);
      expect(seconds).toBeLessThanOrEqual(0.6);
    }
  });
});
