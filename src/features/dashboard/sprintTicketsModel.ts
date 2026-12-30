import type { Insights, Ticket } from "@/types/workspace";

export const groupSprintTickets = (data: Insights, tickets: Ticket[]) => {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const rows = data.items.flatMap((item) => {
    const ticket = byKey.get(item.key);
    const visit = ticket?.visits[item.visitIndex];
    if (!ticket || !visit) return [];
    const reasons = item.reasons.filter(
      (reason) => reason.toLowerCase() !== visit.status.toLowerCase(),
    );
    return [{ item, ticket, visit, reasons }];
  });
  const attention = rows.filter(({ item }) => item.reasons.length > 0);
  const groups = [
    { label: "Needs attention", items: attention },
    { label: "Remaining", items: rows.filter(({ visit }) => !visit.completed) },
    { label: "Done", items: rows.filter(({ visit }) => visit.completed) },
    { label: "All tickets", items: rows },
  ];

  return { groups, attention };
};
