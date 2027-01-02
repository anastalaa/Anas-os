export const RESOURCE_TYPES = [
  "workspace",
  "task",
  "project",
  "note",
  "document",
  "capture",
  "knowledge",
  "culinary",
  "inventory",
  "supplier",
  "purchase",
] as const;

export type ResourceType = (typeof RESOURCE_TYPES)[number];
