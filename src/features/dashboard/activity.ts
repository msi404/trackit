import type { Ticket } from "@/types/workspace";

export const currentVisit = (ticket: Ticket) =>
  ticket.visits[ticket.visits.length - 1];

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
