import { useState, useSyncExternalStore } from "react";
import type { WorklogReport } from "@/types/workspace";
import { useDashboard } from "../context";

const dayFormat: Intl.DateTimeFormatOptions = {
  weekday: "short",
  year: "numeric",
  month: "short",
  day: "numeric",
};
export const dayLabel = new Intl.DateTimeFormat("en-US", {
  ...dayFormat,
  timeZone: "UTC",
});

// Keep the current date accurate across midnight, including with Jira sync off.
function subscribeToDate(notify: () => void) {
  let timer: number;
  function schedule() {
    timer = window.setTimeout(
      () => {
        notify();
        schedule();
      },
      60_000 - (Date.now() % 60_000),
    );
  }
  schedule();
  window.addEventListener("focus", notify);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", notify);
  };
}
export const useWorklogDay = (logs: WorklogReport) => {
  const localDay = new Intl.DateTimeFormat("en-US", {
    ...dayFormat,
    timeZone: logs.timezone ?? "UTC",
  });
  const today = useSyncExternalStore(subscribeToDate, () =>
    localDay.format(Date.now()),
  );

  return { today };
};
export const useWorklogEntries = (logs: WorklogReport) => {
  const { report } = useDashboard();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"logged" | "started" | "longest">("logged");
  const query = search.trim().toLowerCase();
  const matches = new Set(
    report.tickets
      .filter((t) => t.title.toLowerCase().includes(query))
      .map((t) => t.key),
  );
  const order = (entry: WorklogReport["entries"][number]) => {
    if (sort === "longest") return entry.seconds;
    if (sort === "started") return Date.parse(entry.started);
    return entry.loggedAt ? Date.parse(entry.loggedAt) : -Infinity;
  };
  const rows = logs.entries
    .filter(
      (e) =>
        matches.has(e.key) ||
        e.key.toLowerCase().includes(query) ||
        `#${e.id}`.includes(query),
    )
    .sort(
      (a, b) =>
        order(b) - order(a) || Date.parse(b.started) - Date.parse(a.started),
    );

  return { search, setSearch, sort, setSort, query, rows };
};
export const useWorklogGroups = (
  logs: WorklogReport,
  by: "days" | "tickets",
) => {
  const { report } = useDashboard();
  const [selected, setSelected] = useState<string>();
  const tickets = new Map(report.tickets.map((t) => [t.key, t.title]));
  const byDay = by === "days";
  const groups = Object.entries(logs[by]).sort(([a, left], [b, right]) =>
    byDay
      ? b.localeCompare(a)
      : right.seconds - left.seconds || a.localeCompare(b),
  );

  const entries =
    selected === undefined
      ? []
      : logs.entries
          .filter((entry) => (byDay ? entry.day : entry.key) === selected)
          .sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
  const toggle = (key: string) =>
    setSelected((previous) => (key === previous ? undefined : key));
  return { selected, toggle, tickets, byDay, groups, entries };
};
