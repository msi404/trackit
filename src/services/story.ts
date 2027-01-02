import { invoke, isTauri } from "@tauri-apps/api/core";
import { z } from "zod";
import type { Scope, Ticket } from "@/types/workspace";

const sourceSchema = z.object({ label: z.string(), text: z.string() });
const inputSchema = z.object({
  story: z.string(),
  task: z.string(),
  sources: z.array(sourceSchema),
});
const contextSchema = inputSchema.extend({ warnings: z.array(z.string()) });
const reviewSchema = z.object({
  findings: z
    .array(
      z.object({
        kind: z.enum(["Aligned", "Gap", "Conflict", "Clarify"]),
        detail: z.string(),
        sources: z.array(z.int().positive()).min(1),
      }),
    )
    .min(1),
  questions: z.array(z.string()),
  tests: z.array(z.string()),
  title: z.string(),
  description: z.string(),
  criteria: z.array(z.string()),
});
export type StoryInput = z.infer<typeof inputSchema>;
export type StoryContext = z.infer<typeof contextSchema>;
export type Review = z.infer<typeof reviewSchema>;

export async function storyContext(
  scope: Scope,
  ticket: Ticket,
  sample: boolean,
  savedOnly: boolean,
): Promise<StoryContext> {
  if (sample)
    return {
      story: "",
      task: ticket.title,
      warnings: [
        "Sample ticket. Enter the story and acceptance criteria to review this draft.",
      ],
      sources: ticket.comments.map((c) => ({
        label: `${ticket.key} · comment ${c.id} · ${c.at}`,
        text: c.text,
      })),
    };
  return contextSchema.parse(
    await invoke("story_context", { scope, key: ticket.key, savedOnly }),
  );
}

const modelSchema = z.object({
  name: z.string().min(1),
  bytes: z.number().positive(),
  vision: z.boolean(),
});
export type LocalModel = z.infer<typeof modelSchema>;

export async function storyModels() {
  if (!isTauri())
    throw "Open Trackit on Windows to review a story with a local model.";
  return modelSchema.array().parse(await invoke("story_models"));
}

export async function reviewStory({
  input,
  model,
}: {
  input: StoryInput;
  model: string;
}) {
  return reviewSchema.parse(await invoke("review_story", { input, model }));
}
