"use client";

import { motion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { SPRING_REVEAL } from "@/lib/motion/tokens";

/**
 * Entrance reveal for hero blocks and cards (React Bits / Magic UI pattern,
 * implemented with Motion instead of copied Tailwind components — this
 * project has no Tailwind or shadcn setup).
 *
 * Text stays intact in the DOM (no per-character splitting), the animation
 * runs once when the block enters the viewport, and
 * MotionConfig reducedMotion="user" disables transform motion for people
 * who prefer reduced motion.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  style,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        className={className}
        style={style}
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-40px" }}
        transition={{ ...SPRING_REVEAL, delay }}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
