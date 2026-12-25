import { TASK_PRIORITIES, isValidDateOnly, type TaskPriority } from "@/lib/tasks/task";

export const PROJECT_STATUSES = [
  "PLANNED",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
  "ARCHIVED",
  "CANCELLED",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export type ProjectInput = {
  name: string;
  description: string;
  status: ProjectStatus;
  priority: TaskPriority;
  startDate: string;
  targetDate: string;
};

export type ProjectValidation =
  | { ok: true; value: ProjectInput }
  | { ok: false; errors: string[] };

export function validateProjectInput(input: {
  name: string;
  description?: string;
  status: string;
  priority: string;
  startDate?: string;
  targetDate?: string;
}): ProjectValidation {
  const errors: string[] = [];
  const name = input.name.trim();
  const description = (input.description ?? "").trim();
  const startDate = (input.startDate ?? "").trim();
  const targetDate = (input.targetDate ?? "").trim();

  if (name.length < 2 || name.length > 160) {
    errors.push("Project name must be between 2 and 160 characters.");
  }
  if (description.length > 2000) {
    errors.push("Description must be 2000 characters or fewer.");
  }
  if (!PROJECT_STATUSES.includes(input.status as ProjectStatus)) {
    errors.push("Choose a valid project status.");
  }
  if (!TASK_PRIORITIES.includes(input.priority as TaskPriority)) {
    errors.push("Choose a valid project priority.");
  }
  if (startDate && !isValidDateOnly(startDate)) {
    errors.push("Start date must be a real date.");
  }
  if (targetDate && !isValidDateOnly(targetDate)) {
    errors.push("Target date must be a real date.");
  }
  if (startDate && targetDate && targetDate < startDate) {
    errors.push("Target date cannot be before the start date.");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      name,
      description,
      status: input.status as ProjectStatus,
      priority: input.priority as TaskPriority,
      startDate,
      targetDate,
    },
  };
}
