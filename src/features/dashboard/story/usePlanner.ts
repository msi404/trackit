import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Store, useSelector } from "@tanstack/react-store";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type Focus,
  generateSubtasks,
  listStories,
  planningDetail,
  type StoryDetail,
  type StorySummary,
} from "@/services/planning";
import { errorMessage } from "@/services/workspace";
import type { Scope } from "@/types/workspace";
import type { DraftSet } from "./drafts";

interface Work {
  focus: Focus;
  output?: DraftSet;
  previous?: DraftSet;
  view: "story" | "drafts";
  index: number;
  error?: string;
}
const blank: Work = { focus: "Full", view: "story", index: 0 };

export const useStoryPanels = () => {
  const page = useRef<HTMLDivElement>(null);
  const [showList, toggleList] = useState(true);
  const [showDetails, toggleDetails] = useState(true);
  useLayoutEffect(() => {
    if (!page.current || typeof ResizeObserver === "undefined") return;
    let wide: boolean | undefined;
    const observer = new ResizeObserver(([entry]) => {
      const enough = entry.contentRect.width >= 1070;
      if (wide !== enough) toggleDetails(enough);
      wide = enough;
    });
    observer.observe(page.current);
    return () => observer.disconnect();
  }, []);
  return { page, showList, toggleList, showDetails, toggleDetails };
};
const queryOptions = {
  staleTime: Infinity,
  gcTime: Infinity,
  networkMode: "always",
  retry: false,
  refetchOnWindowFocus: false,
} as const;

interface PlannerSession {
  filter: string;
  noTasks: boolean;
  selection?: string;
  work: Record<string, Work>;
  generating?: string;
}

const createSession = () =>
  new Store<PlannerSession>({ filter: "", noTasks: false, work: {} });

export const usePlanner = (scope: Scope, sample: boolean) => {
  const client = useQueryClient();
  const base = ["jira", "planning", sample, scope.project.id, scope.sprint?.id];
  // Each connection owns its stores. A late model reply can only update its original store.
  const { data: session } = useQuery({
    ...queryOptions,
    queryKey: [...base, "session"],
    enabled: false,
    queryFn: createSession,
    initialData: createSession,
  });
  const { filter, noTasks, selection, work, generating } = useSelector(session);
  const patchSession = (patch: Partial<PlannerSession>) =>
    session.setState((prev) => ({ ...prev, ...patch }));
  const [copied, setCopied] = useState<{ key: string; label: string }>();
  const list = useQuery({
    ...queryOptions,
    queryKey: [...base, "list"],
    queryFn: () => listStories(scope, sample),
  });
  const term = filter.trim().toLowerCase();
  const rows = (list.data ?? []).filter(
    (item) =>
      (!noTasks || item.children === 0) &&
      `${item.key} ${item.title}`.toLowerCase().includes(term),
  );
  const current = rows.find((item) => item.key === selection) ?? rows[0];
  const key = current?.key;
  const detail = useQuery({
    ...queryOptions,
    queryKey: [...base, "story", key],
    enabled: !!key,
    queryFn: () => planningDetail(scope, key, sample),
  });
  const state = work[key] ?? blank;
  const change = (id: string, patch: Partial<Work>) => {
    setCopied(undefined);
    session.setState((prev) => ({
      ...prev,
      work: { ...prev.work, [id]: { ...(prev.work[id] ?? blank), ...patch } },
    }));
  };
  const update = (patch: Partial<Work>) => change(key, patch);
  const requirements = [
    detail.data?.description.text,
    ...(detail.data?.criteria.map((item) => item.text) ?? []),
  ]
    .filter(Boolean)
    .join("\n");
  const run = async (story: StorySummary, data: StoryDetail, model: string) => {
    if (session.get().generating) return;
    const input = {
      title: story.title,
      requirements,
      existing: data.existing?.map(({ key, title }) => ({ key, title })) ?? [],
      focus: state.focus,
    };
    change(story.key, { error: undefined });
    patchSession({ generating: story.key });
    try {
      const plan = await generateSubtasks({ input, model });
      change(story.key, {
        output: {
          parent: story.key,
          tasks: plan.drafts,
          questions: plan.questions,
          focus: input.focus,
          model,
          requirements,
        },
        previous: state.output,
        view: "drafts",
        index: 0,
      });
    } catch (error) {
      change(story.key, { error: errorMessage(error) });
    } finally {
      patchSession({ generating: undefined });
    }
  };
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied({ key, label });
    } catch {
      setCopied({ key, label: "Select the text and press Ctrl+C." });
    }
  };
  const refresh = async () => {
    const result = await list.refetch();
    if (result.error || client.getQueryData([...base, "session"]) !== session)
      return;
    const queryKey = [...base, "story"];
    client.removeQueries({ queryKey, type: "inactive" });
    if (result.data?.some((row) => row.key === key))
      await client.refetchQueries({ queryKey, type: "active" });
  };
  return {
    filter,
    setFilter: (filter: string) => patchSession({ filter }),
    noTasks,
    setNoTasks: (noTasks: boolean) => patchSession({ noTasks }),
    rows,
    list,
    current,
    detail,
    requirements,
    select: (key: string) => {
      setCopied(undefined);
      patchSession({ selection: key });
    },
    work,
    state,
    update,
    copy,
    copied: copied?.key === key ? copied?.label : undefined,
    run,
    pending: !!generating,
    generating,
    refresh,
    refreshing: list.isFetching || detail.isFetching,
  };
};

export type Planner = ReturnType<typeof usePlanner>;
