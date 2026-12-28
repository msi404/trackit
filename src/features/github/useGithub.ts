import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type Choices,
  cancelGithub,
  disconnectGithub,
  githubRepositories,
  githubStatus,
  openGithubTokenPage,
  saveGithub,
} from "@/services/github";
import { errorMessage } from "@/services/workspace";

const queryKey = ["jira", "github", "selection"] as const;

export function useGithub() {
  const cache = useQueryClient();
  const status = useQuery({
    queryKey,
    queryFn: githubStatus,
    networkMode: "always",
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const [draft, setDraft] = useState<Choices>();
  const [ids, select] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saved = status.data;
  const revision = draft?.revision;
  useEffect(
    () => () => {
      if (revision !== undefined) void cancelGithub(revision).catch(() => {});
    },
    [revision],
  );

  async function run(message: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(message);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }

  const load = (reconnect: boolean) =>
    run(
      reconnect
        ? "Waiting for Windows sign-in and GitHub"
        : "Reading repositories",
      async () => {
        const next = await githubRepositories(reconnect);
        const previous =
          saved?.accountId === next.catalog.accountId ? saved.repositories : [];
        const available = new Set(
          next.catalog.repositories.map((repo) => repo.id),
        );
        const retained = previous
          .map((repo) => repo.id)
          .filter((id) => available.has(id));
        if (retained.length < previous.length) {
          setNotice(
            "Some saved repositories are unavailable. Saving will remove them from your selection.",
          );
        }
        select(retained);
        setDraft(next);
      },
    );

  const save = () =>
    run("Saving GitHub connection", async () => {
      if (!draft) return;
      const selection = await saveGithub(draft.revision, ids);
      cache.setQueryData(queryKey, selection);
      setDraft(undefined);
      setNotice("GitHub connection saved on this device.");
    });

  const disconnect = () =>
    run("Removing GitHub connection", async () => {
      await disconnectGithub();
      cache.setQueryData(queryKey, null);
      setNotice("GitHub disconnected. Your Jira workspace is unchanged.");
    });

  function cancel() {
    setDraft(undefined);
    setError("");
    setNotice("");
  }

  return {
    saved,
    draft,
    ids,
    select,
    busy,
    notice,
    load,
    save,
    cancel,
    disconnect,
    error: status.isError ? errorMessage(status.error) : error,
    loading: status.isPending,
    failed: status.isError,
    retry: status.refetch,
    openTokenPage: () => run("Opening GitHub", openGithubTokenPage),
  };
}
