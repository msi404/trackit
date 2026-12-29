import type { Ticket } from "@/types/workspace";

export const currentVisit = (ticket: Ticket) =>
  ticket.visits[ticket.visits.length - 1];

export function currentStatusCounts(tickets: Ticket[]) {
  const counts = new Map<string, number>();
  for (const ticket of tickets) {
    const name = currentVisit(ticket).status;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

// Rust sends visits and comments in chronological order. Keep the posting
// position independent of the transition a comment may explain.
export function ticketActivity(ticket: Ticket) {
  const byId = new Map(ticket.comments.map((note) => [note.id, note]));
  const sources = new Map<string, string[]>();
  const groups = ticket.visits.map((visit, index) => ({
    index,
    visit,
    comments: [] as Ticket["comments"],
    cited: visit.sources.flatMap(({ commentId, signals }) => {
      const note = byId.get(commentId);
      if (!note) return [];
      sources.set(commentId, signals);
      return [note];
    }),
  }));
  let index = 0;
  for (const note of ticket.comments) {
    const at = Date.parse(note.at);
    while (
      index + 1 < groups.length &&
      Date.parse(groups[index + 1].visit.at) <= at
    ) {
      index++;
    }
    groups[index].comments.push(note);
  }
  return { groups, sources };
}
export type ActivityGroup = ReturnType<typeof ticketActivity>["groups"][number];

// Jira's reply references can cross visit boundaries. Index the complete
// chronological discussion once, before filtering a visit or paging its notes.
export function pendingActivity(ticket: Ticket) {
  const { groups } = ticketActivity(ticket);
  const threadById = new Map<string, Ticket["comments"]>();
  const statusById = new Map<string, string>();
  for (const { visit, comments } of groups) {
    for (const note of comments) {
      const parentThread = note.reply && threadById.get(note.reply.id);
      const thread = parentThread ?? [];
      thread.push(note);
      threadById.set(note.id, thread);
      statusById.set(note.id, visit.status);
    }
  }
  return { groups, threadById, statusById };
}
export type PendingActivity = ReturnType<typeof pendingActivity>;
