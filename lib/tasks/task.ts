export const TASK_STATUSES = [
  "TODO",
  "IN_PROGRESS",
  "BLOCKED",
  "DONE",
  "CANCELLED",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type TaskInput = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  assignedTo: string;
};

export type TaskValidation =
  | { ok: true; value: TaskInput }
  | { ok: false; errors: string[] };

export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Store a due date at midday UTC so the calendar day survives timezones. */
export function dueDateToTimestamp(dueDate: string): string | null {
  return dueDate ? `${dueDate}T12:00:00.000Z` : null;
}

export function validateTaskInput(input: {
  title: string;
  description?: string;
  status: string;
  priority: string;
  dueDate?: string;
  assignedTo?: string;
}): TaskValidation {
  const errors: string[] = [];
  const title = input.title.trim();
  const description = (input.description ?? "").trim();
  const dueDate = (input.dueDate ?? "").trim();
  const assignedTo = (input.assignedTo ?? "").trim();

  if (title.length < 2 || title.length > 200) {
    errors.push("Task title must be between 2 and 200 characters.");
  }
  if (description.length > 2000) {
    errors.push("Description must be 2000 characters or fewer.");
  }
  if (!TASK_STATUSES.includes(input.status as TaskStatus)) {
    errors.push("Choose a valid task status.");
  }
  if (!TASK_PRIORITIES.includes(input.priority as TaskPriority)) {
    errors.push("Choose a valid task priority.");
  }
  if (dueDate && !isValidDateOnly(dueDate)) {
    errors.push("Due date must be a real date.");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      title,
      description,
      status: input.status as TaskStatus,
      priority: input.priority as TaskPriority,
      dueDate,
      assignedTo,
    },
  };
}
