import type { Draft, Focus } from "@/services/planning";

export const focuses: Record<Focus, string> = {
  Full: "Full story",
  Frontend: "Frontend",
  Backend: "Backend",
  QA: "QA",
};
export type DraftSet = {
  parent: string;
  tasks: Draft[];
  questions: string[];
  model: string;
  focus: Focus;
  requirements: string;
};

const section = (title: string, items: string[]) =>
  items.length ? [title, ...items.map((item) => `• ${item}`)].join("\n") : "";
export const draftSections = [
  ["scope", "Scope"],
  ["criteria", "Acceptance criteria"],
  ["tests", "QA scenarios"],
  ["dependencies", "Dependencies"],
  ["questions", "Questions to confirm"],
] as const;

export const taskText = (draft: Draft, parent: string) =>
  [
    `Parent story · ${parent}`,
    `Objective\n${draft.objective}`,
    ...draftSections.map(([key, title]) => section(title, draft[key])),
  ]
    .filter(Boolean)
    .join("\n\n");

export const allText = (set: DraftSet) =>
  [
    ...set.tasks.map((task) =>
      [task.title, taskText(task, set.parent)].join("\n\n"),
    ),
    section("Shared questions", set.questions),
  ]
    .filter(Boolean)
    .join("\n\n———\n\n");
