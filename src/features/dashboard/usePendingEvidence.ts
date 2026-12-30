import { useState } from "react";
import type { Ticket } from "@/types/workspace";
import type { ActivityGroup, PendingActivity } from "./activity";
import { useDashboard } from "./context";

export function visitComments({ comments, cited }: ActivityGroup) {
  // In a filtered view a source from a different status may be off screen.
  // Merge by ID there only. In full history, jump to the original posting.
  return !cited.length
    ? comments
    : Array.from(
        new Map(
          [...comments, ...cited].map((note) => [note.id, note]),
        ).values(),
      ).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
export const usePendingEvidence = (
  activity: PendingActivity,
  index: number,
  ticket: Ticket,
) => {
  const { open, activityDate, missingComments } = useDashboard();
  const [view, select] = useState("default");
  const group = activity.groups[index];
  const { visit, cited } = group;
  // A comment in this interval may be evidence for a different Pending visit.
  const sources = new Map(
    visit.sources.map(({ commentId, signals }) => [commentId, signals]),
  );
  const unavailable = missingComments.includes(ticket.key);
  const context = visitComments(group);
  const primary = cited.length
    ? cited
    : context.length
      ? context
      : ticket.comments;
  const threads = Array.from(
    new Set(primary.map((note) => activity.threadById.get(note.id) ?? [note])),
  );
  const options = [
    {
      id: "default",
      label: cited.length
        ? "Cited"
        : context.length
          ? "This visit"
          : "All comments",
      notes: primary,
    },
  ];
  if (threads.some((thread) => thread.length > 1)) {
    options.push({
      id: "threads",
      label: "With replies",
      notes: threads.flat(),
    });
  }
  if (
    context.length > primary.length &&
    context.length < ticket.comments.length
  ) {
    options.push({ id: "visit", label: "Visit context", notes: context });
  }
  if (
    context.length &&
    (ticket.comments.length > primary.length || options.length > 1)
  ) {
    options.push({ id: "all", label: "All comments", notes: ticket.comments });
  }
  const selected = options.find((option) => option.id === view) ?? options[0];
  const list = { issue: ticket.key, sources, statusById: activity.statusById };
  const label = `Discussion for ${ticket.key} at ${visit.at}`;

  return {
    open,
    activityDate,
    select,
    visit,
    context,
    threads,
    unavailable,
    options,
    selected,
    list,
    label,
  };
};
