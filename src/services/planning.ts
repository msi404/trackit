import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import {
  jiraDocument,
  link,
  type Scope,
  ticketDetailsSchema,
} from "@/types/workspace";

const existing = z.object({ key: z.string(), title: z.string() });
const summary = existing.extend({
  status: z.string(),
  children: z.number().nullable(),
});
const list = z.array(z.string());
const field = z.object({ text: z.string(), document: jiraDocument.nullable() });
const detail = z.object({
  description: field,
  criteria: z.array(field),
  images: z.array(
    z.object({ id: z.string(), name: z.string(), inline: z.boolean() }),
  ),
  details: ticketDetailsSchema,
  extra: z.array(z.tuple([z.string(), z.string()])),
  existing: z.array(link).nullable(),
  links: z.array(link),
  points: z.record(z.string(), z.number()),
  progress: z
    .object({
      done: z.number(),
      active: z.number(),
      todo: z.number(),
      unknown: z.number(),
    })
    .nullable(),
  partial: z.boolean(),
});
const draft = z.object({
  title: z.string(),
  objective: z.string(),
  scope: list,
  criteria: list,
  tests: list,
  dependencies: list,
  questions: list,
  source: z.string(),
});
const plan = z.object({ drafts: z.array(draft), questions: list });
export type StorySummary = z.infer<typeof summary>;
export type StoryDetail = z.infer<typeof detail>;
export type Draft = z.infer<typeof draft>;
export type Plan = z.infer<typeof plan>;
export type Focus = "Full" | "Frontend" | "Backend" | "QA";
export type PlanningInput = Pick<StorySummary, "title"> & {
  requirements: string;
  existing: z.infer<typeof existing>[];
  focus: Focus;
};

export async function listStories(scope: Scope, sample: boolean) {
  if (sample)
    return (await import("@/fixtures/planning"))
      .stories(scope)
      .map(({ key, title, status, existing }) => ({
        key,
        title,
        status,
        children: existing.length,
      }));
  return summary.array().parse(await invoke("list_stories", { scope }));
}
export async function planningDetail(
  scope: Scope,
  key: string,
  sample: boolean,
) {
  if (sample) {
    const sampleStory = (await import("@/fixtures/planning"))
      .stories(scope)
      .find((item) => item.key === key);
    const plain = (text: string) => ({ text, document: null });
    if (sampleStory)
      return detail.parse({
        ...sampleStory,
        description: plain(sampleStory.description),
        criteria: sampleStory.criteria.map(plain),
        images: [],
        links: [],
        points: {},
        extra: [],
        existing: sampleStory.existing.map((item, i) => ({
          ...item,
          relation: "Subtask",
          subtask: true,
          status: i === 0 ? "In development" : "Done",
          statusCategory: i === 0 ? "inProgress" : "done",
          assignee: "Alex Lee",
          priority: "Medium",
        })),
        progress: sampleStory.existing.length
          ? {
              done: sampleStory.existing.length - 1,
              active: 1,
              todo: 0,
              unknown: 0,
            }
          : null,
        details: {
          assignee: "Alex Lee",
          reporter: "Taylor Reed",
          priority: "Medium",
          sprints: scope.sprint ? [scope.sprint.name] : [],
          components: ["Web"],
          description: null,
          parent: null,
          originalSeconds: null,
          spentSeconds: null,
          remainingSeconds: null,
        },
      });
    throw "Story unavailable in this selection.";
  }
  return detail.parse(await invoke("planning_detail", { scope, key }));
}
export async function generateSubtasks({
  input,
  model,
}: {
  input: PlanningInput;
  model: string;
}) {
  return plan.parse(await invoke("generate_subtasks", { input, model }));
}
