import { useId, useMemo } from "react";
import Button from "@atlaskit/button/default/button";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import {
  DropdownItemCheckbox,
  DropdownItemCheckboxGroup,
} from "@atlaskit/dropdown-menu";
import { ChevronDownIcon, FilterIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { IssueTypeIcon, issueTypeLabel } from "./IssueTypeIcon";

const fields = [
  "Issue type",
  "Linked work",
  "Comments",
  "Pending history",
] as const;
type Field = (typeof fields)[number];
export type TicketFilter = { field: Field; value: string };

function valueFor(field: Field, ticket: Ticket, missing: Set<string>) {
  switch (field) {
    case "Issue type":
      return issueTypeLabel(ticket);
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
  const active = fields
    .map((field) => ({
      field,
      values: selected
        .filter((item) => item.field === field)
        .map((item) => item.value),
    }))
    .filter(({ values }) => values.length);
  return (ticket: Ticket) =>
    active.every(({ field, values }) =>
      values.includes(valueFor(field, ticket, missing)),
    );
}

export function TicketFilters({
  tickets,
  missing,
  selected,
  onChange,
}: {
  tickets: Ticket[];
  missing: Set<string>;
  selected: TicketFilter[];
  onChange: (filters: TicketFilter[]) => void;
}) {
  const id = useId();
  const groups = useMemo(
    () =>
      fields.map((field) => {
        const examples = new Map(
          tickets.map((t) => [valueFor(field, t, missing), t]),
        );
        return {
          field,
          options: [...examples].sort(([a], [b]) => a.localeCompare(b)),
        };
      }),
    [tickets, missing],
  );
  return (
    <DropdownMenu<HTMLButtonElement>
      placement="bottom-end"
      menuLabel="Ticket filters"
      trigger={({ triggerRef, ...props }) => (
        <Button
          {...props}
          ref={triggerRef}
          iconBefore={FilterIcon}
          iconAfter={ChevronDownIcon}
          isSelected={selected.length > 0 || props.isSelected}
        >
          Filters{selected.length > 0 && " (" + selected.length + ")"}
        </Button>
      )}
    >
      {groups.map(({ field, options }, groupIndex) => {
        const groupId = id + "-" + groupIndex;
        return (
          <DropdownItemCheckboxGroup key={field} title={field} id={groupId}>
            {options.map(([value, ticket], index) => {
              const active = selected.find(
                (item) => item.field === field && item.value === value,
              );
              return (
                <DropdownItemCheckbox
                  key={value}
                  id={groupId + "-" + index}
                  isSelected={!!active}
                  shouldTitleWrap
                  onClick={() =>
                    onChange(
                      active
                        ? selected.filter((item) => item !== active)
                        : [...selected, { field, value }],
                    )
                  }
                >
                  {field === "Issue type" ? (
                    <span className="flex items-center gap-2">
                      <span aria-hidden>
                        <IssueTypeIcon item={ticket} />
                      </span>
                      {value}
                    </span>
                  ) : (
                    value
                  )}
                </DropdownItemCheckbox>
              );
            })}
          </DropdownItemCheckboxGroup>
        );
      })}
    </DropdownMenu>
  );
}
