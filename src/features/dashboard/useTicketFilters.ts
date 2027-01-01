import { useMemo } from "react";
import type { Ticket } from "@/types/workspace";
import { issueType } from "./issueType";

const fields = [
  "Issue type",
  "Linked work",
  "Comments",
  "Pending history",
] as const;
export const overDayField = "Over 24h in one visit";
const overDayStatuses = [
  "Progress review",
  "In QA",
  "Ready for QA",
  "Pending",
] as const;
type Field = (typeof fields)[number];
export type TicketFilter = {
  field: Field | typeof overDayField;
  value: string;
};

function valueFor(field: Field, ticket: Ticket, missing: Set<string>) {
  switch (field) {
    case "Issue type":
      return issueType(ticket).label;
    case "Linked work":
      return ticket.links.length ? "Has linked work" : "No linked work";
    case "Comments":
      if (missing.has(ticket.key)) return "Comments unavailable";
      return ticket.comments.length ? "Has comments" : "No comments";
    case "Pending history":
      return ticket.visits.some((visit) => visit.reason)
        ? "Entered Pending"
        : "No Pending visits";
  }
}

export function ticketFilterPredicate(
  selected: TicketFilter[],
  missing: Set<string>,
) {
  const statuses = new Set(
    selected
      .filter((item) => item.field === overDayField)
      .map((item) => item.value.toLowerCase()),
  );
  const active = fields
    .map((field) => ({
      field,
      values: selected
        .filter((item) => item.field === field)
        .map((item) => item.value),
    }))
    .filter(({ values }) => values.length);
  return (ticket: Ticket) =>
    (!statuses.size ||
      ticket.visits.some(
        (visit) => visit.exceedsDay && statuses.has(visit.status.toLowerCase()),
      )) &&
    active.every(({ field, values }) =>
      values.includes(valueFor(field, ticket, missing)),
    );
}

export const useTicketFilters = (
  tickets: Ticket[],
  missing: Set<string>,
  selected: TicketFilter[],
  onChange: (filters: TicketFilter[]) => void,
) => {
  const groups = useMemo(
    () => [
      {
        field: overDayField,
        options: overDayStatuses.map((status) => [status, undefined] as const),
      } as const,
      ...fields.map((field) => {
        const examples = new Map(
          tickets.map((t) => [valueFor(field, t, missing), t]),
        );
        return {
          field,
          options: [...examples].sort(([a], [b]) => a.localeCompare(b)),
        };
      }),
    ],
    [tickets, missing],
  );

  const option = (field: TicketFilter["field"], value: string) => {
    const active = selected.find(
      (item) => item.field === field && item.value === value,
    );
    return {
      isSelected: !!active,
      onClick: () =>
        onChange(
          active
            ? selected.filter((item) => item !== active)
            : [...selected, { field, value }],
        ),
    };
  };
  return { groups, option };
};
