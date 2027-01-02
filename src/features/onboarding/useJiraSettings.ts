import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { openTokenPage, projects, sprints } from "@/services/workspace";
import type { WorkspaceController } from "./useWorkspace";

export const useJiraSignIn = (c: WorkspaceController) => {
  const [site, setSite] = useState(c.data?.site ?? "");
  const [remember, setRemember] = useState(false);
  const [failed, setFailed] = useState(false);
  const openTokens = () => openTokenPage().catch(() => setFailed(true));
  const connect = () => c.connect(site.trim(), remember);
  return { site, setSite, remember, setRemember, failed, openTokens, connect };
};
export const useScopePicker = (c: WorkspaceController) => {
  const [id, setId] = useState(c.current?.scope.project.id ?? "");
  const [sprintId, setSprintId] = useState("select");
  const available = useQuery({
    queryKey: ["jira", "projects"],
    queryFn: projects,
    retry: false,
  });
  const project = available.data?.find((p) => p.id === id);
  const active = useQuery({
    queryKey: ["jira", "sprints", id],
    queryFn: () => sprints(id),
    enabled: !!project,
    retry: false,
  });
  const sprint = active.data?.find((s) => String(s.id) === sprintId) ?? null;

  const failed = available.error || active.error;
  const projectOptions =
    available.data?.map((p) => ({
      label: `${p.name} (${p.key})`,
      value: p.id,
    })) ?? [];
  const sprintOptions = [
    ...(active.data ?? []).map((s) => ({ label: s.name, value: String(s.id) })),
    { label: "Entire project · all my tickets", value: "" },
  ];

  return {
    id,
    setId,
    sprintId,
    setSprintId,
    available,
    active,
    project,
    sprint,
    failed,
    projectOptions,
    sprintOptions,
  };
};
