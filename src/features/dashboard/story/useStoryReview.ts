import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { usePreference } from "@/lib/usePreference";
import {
  reviewStory,
  type StoryInput,
  storyContext,
  storyModels,
} from "@/services/story";
import type { Scope, Ticket } from "@/types/workspace";

export const defaultStoryModel = "qwen3.5:9b";

export const useStoryContext = (
  scope: Scope,
  ticket: Ticket,
  sample: boolean,
) => {
  const [savedOnly, setSavedOnly] = useState(false);
  const context = useQuery({
    queryKey: [
      "story-context",
      scope.project.id,
      scope.sprint?.id,
      ticket.key,
      sample,
      savedOnly,
    ],
    queryFn: () => storyContext(scope, ticket, sample, savedOnly),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    networkMode: "always",
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  return { context, savedOnly, showSaved: () => setSavedOnly(true) };
};

export const useLocalModels = () =>
  useQuery({
    queryKey: ["story-models"],
    queryFn: storyModels,
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: "always",
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const useModelChoice = (choices: string[]) => {
  const [preferred, choose] = usePreference(
    "trackit.storyModel",
    choices,
    defaultStoryModel,
  );
  const model = choices.includes(preferred) ? preferred : choices[0];
  return { model, choose };
};

export const useStoryReview = (initial: StoryInput, choices: string[]) => {
  const { model, choose } = useModelChoice(choices);
  const [story, setStory] = useState(initial.story);
  const [task, setTask] = useState(initial.task);
  const [include, setInclude] = useState(true);
  const [copy, setCopy] = useState("");
  const [draft, setDraft] = useState<string>();
  const result = useMutation({
    mutationFn: reviewStory,
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  const input = { story, task, sources: include ? initial.sources : [] };
  const evidence = [
    { label: "Story and acceptance criteria", text: story },
    { label: "Subtask draft", text: task },
    ...input.sources,
  ];
  const run = () => {
    setCopy("");
    setDraft(undefined);
    result.mutate({ input, model });
  };
  const copyDraft = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopy("Copied to clipboard");
    } catch {
      setCopy("Select the draft and press Ctrl+C to copy it.");
    }
  };
  return {
    story,
    setStory,
    task,
    setTask,
    include,
    setInclude,
    evidence,
    result,
    run,
    copy,
    copyDraft,
    draft,
    setDraft: (value: string) => {
      setCopy("");
      setDraft(value);
    },
    model,
    choose,
  };
};
