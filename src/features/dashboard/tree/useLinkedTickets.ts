import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { errorMessage, loadLinkedTicket } from "@/services/workspace";
import { useDashboard } from "../context";
import type { ContextItem } from "./layout";

// Keep contextual reads local to this root. Shared links reuse
// one request, while each relationship has its own expansion state.
export function useLinkedTickets() {
  const client = useQueryClient();
  const { report, sample } = useDashboard();
  const [linked, setLinked] = useState(new Map<string, ContextItem>());
  const contexts = useMemo(() => {
    const items = new Map(linked);
    for (const ticket of report.tickets) items.set(ticket.key, { ticket });
    return items;
  }, [linked, report.tickets]);
  const [expanded, setExpanded] = useState(new Set<string>());
  const loading = useRef(new Set<string>());

  async function load(key: string) {
    if (loading.current.has(key)) return;
    loading.current.add(key);
    if (contexts.has(key))
      setLinked((prev) => {
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
    try {
      const item = await client.fetchQuery({
        queryKey: ["jira", "linked", sample, key],
        queryFn: () => loadLinkedTicket(key, sample),
        staleTime: 60000,
        gcTime: 900000,
        retry: false,
      });
      setLinked((prev) => new Map(prev).set(key, item));
    } catch (error) {
      setLinked((prev) =>
        new Map(prev).set(key, { error: errorMessage(error) }),
      );
    } finally {
      loading.current.delete(key);
    }
  }

  function toggle(id: string, key: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) {
      next.add(id);
      if (!contexts.has(key)) void load(key);
    }
    setExpanded(next);
  }

  return { contexts, expanded, toggle, retry: load };
}
