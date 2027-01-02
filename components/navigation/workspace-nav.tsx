"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, MotionConfig } from "motion/react";
import { SPRING_NAV } from "@/lib/motion/tokens";

/**
 * Liquid glass workspace navigation.
 * Desktop: floating glass rail on the left with every module.
 * Mobile: floating glass tab bar with the five daily destinations
 * (Command, Tasks, AI, Culinary, Members); the rest stay one tap away
 * from the workspace home module grid.
 */

type NavItem = {
  label: string;
  segment: string; // "" is the workspace home (Command)
  icon: IconName;
  mobile: boolean;
};

type IconName =
  | "grid"
  | "check"
  | "folder"
  | "note"
  | "doc"
  | "chef"
  | "box"
  | "spark"
  | "users";

const ITEMS: NavItem[] = [
  { label: "Command", segment: "", icon: "grid", mobile: true },
  { label: "Tasks", segment: "tasks", icon: "check", mobile: true },
  { label: "Projects", segment: "projects", icon: "folder", mobile: false },
  { label: "Notes", segment: "notes", icon: "note", mobile: false },
  { label: "Documents", segment: "documents", icon: "doc", mobile: false },
  { label: "Inventory", segment: "inventory", icon: "box", mobile: true },
  { label: "Culinary", segment: "culinary", icon: "chef", mobile: false },
  { label: "AI", segment: "assistant", icon: "spark", mobile: true },
  { label: "Members", segment: "members", icon: "users", mobile: false },
];

export function WorkspaceNav({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const base = `/workspaces/${workspaceId}`;

  return (
    <MotionConfig reducedMotion="user">
    <nav className="workspace-nav glass" aria-label="Workspace">
      <Link href="/dashboard" className="workspace-nav-logo" aria-label="Operavia Command Center">
        O
      </Link>
      {ITEMS.map((item) => {
        const href = item.segment ? `${base}/${item.segment}` : base;
        const active =
          item.segment === ""
            ? pathname === base
            : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={item.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`workspace-nav-item${active ? " is-active" : ""}${
              item.mobile ? "" : " is-desktop-only"
            }`}
          >
            {active ? (
              <motion.span
                className="workspace-nav-capsule"
                layoutId="workspace-nav-active"
                transition={SPRING_NAV}
                aria-hidden="true"
              />
            ) : null}
            <NavIcon name={item.icon} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
    </MotionConfig>
  );
}

function NavIcon({ name }: { name: IconName }) {
  const common = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "grid":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
          <path d="m8 12.5 2.6 2.6L16 9.5" />
        </svg>
      );
    case "folder":
      return (
        <svg {...common}>
          <path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
        </svg>
      );
    case "note":
      return (
        <svg {...common}>
          <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
          <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
        </svg>
      );
    case "doc":
      return (
        <svg {...common}>
          <path d="M6 3.5h7.5L18.5 8v12.5h-12.5Z" />
          <path d="M13.5 3.5V8h5" />
        </svg>
      );
    case "chef":
      return (
        <svg {...common}>
          <path d="M4 16.5a8 8 0 0 1 16 0Z" />
          <path d="M2.5 20h19" />
          <path d="M12 8.5V6" />
          <circle cx="12" cy="4.8" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "box":
      return (
        <svg {...common}>
          <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5Z" />
          <path d="m4 8.5 8 4.5 8-4.5M12 13v7" />
        </svg>
      );
    case "spark":
      return (
        <svg {...common}>
          <path
            d="M12 3.5 13.8 10.2 20.5 12 13.8 13.8 12 20.5 10.2 13.8 3.5 12 10.2 10.2Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8.5" r="3.4" />
          <path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
          <path d="M15.5 5.6a3.4 3.4 0 0 1 0 5.9M17.8 15.3c1.5.7 2.4 2 2.7 4.2" />
        </svg>
      );
  }
}
