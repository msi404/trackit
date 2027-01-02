import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import {
  DropdownItemCheckbox,
  DropdownItemCheckboxGroup,
} from "@atlaskit/dropdown-menu";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import Tooltip from "@atlaskit/tooltip";
import { type ReactNode, useId, useState } from "react";
import { EmptyView } from "@/components/EmptyView";
import {
  ColumnsIcon,
  PriorityHighestIcon,
  PriorityHighIcon,
  PriorityLowestIcon,
  PriorityLowIcon,
  PriorityMediumIcon,
} from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { PageControls } from "./Pagination";
import { ProfileAvatar } from "./ProfileAvatar";
import { StatusBadge } from "./Status";
import { JiraLink } from "./TicketContext";
import { usePage } from "./usePage";

type Item = Ticket["links"][number];
const priorities = new Map([
  ["highest", PriorityHighestIcon],
  ["high", PriorityHighIcon],
  ["medium", PriorityMediumIcon],
  ["low", PriorityLowIcon],
  ["lowest", PriorityLowestIcon],
]);
const unavailable = <span className="text-muted-foreground">Unavailable</span>;

const Work = ({ item }: { item: Item }) => {
  return (
    <div className="flex items-center gap-1.5">
      <IssueTypeIcon item={item} />
      <span className="shrink-0 text-link">
        <JiraLink issue={item.key} label={item.key} />
      </span>
      <span className="min-w-0">
        <Tooltip content={item.title} tag="span">
          <bdi className="block truncate">{item.title}</bdi>
        </Tooltip>
      </span>
    </div>
  );
};

export const Priority = ({ value }: { value: Item["priority"] }) => {
  if (!value) return unavailable;
  const name = value.toLowerCase();
  const Icon = priorities.get(name);
  return (
    <span className="flex items-center gap-1.5">
      {Icon && (
        <span className="linked-priority" data-priority={name}>
          <Icon label="" color="currentColor" />
        </span>
      )}
      {value}
    </span>
  );
};

const Assignee = ({ item }: { item: Item }) => {
  const name = item.assignee;
  if (!name) return unavailable;
  if (name === "Unassigned")
    return <span className="text-muted-foreground">{name}</span>;
  return (
    <Tooltip content={name} tag="span">
      <span className="flex items-center gap-1.5">
        <ProfileAvatar
          kind="assignees"
          id={item.key}
          name={name}
          size="small"
        />
        <bdi className="truncate">{name}</bdi>
      </span>
    </Tooltip>
  );
};

const columns: {
  name: string;
  width?: number;
  render: (item: Item) => ReactNode;
}[] = [
  { name: "Relationship", width: 16, render: (item) => item.relation },
  { name: "Work", render: (item) => <Work item={item} /> },
  {
    name: "Priority",
    width: 14,
    render: (item) => <Priority value={item.priority} />,
  },
  {
    name: "Assignee",
    width: 18,
    render: (item) => <Assignee item={item} />,
  },
  {
    name: "Status",
    width: 15,
    render: ({ status, statusCategory }) =>
      status ? (
        <StatusBadge status={status} category={statusCategory} />
      ) : (
        unavailable
      ),
  },
];

export const LinkedWorkItems = ({
  ticket,
  subtaskPoints,
}: {
  ticket: Pick<Ticket, "key" | "links">;
  subtaskPoints?: Record<string, number>;
}) => {
  const [expanded, expand] = useState(false);
  const fields: typeof columns = subtaskPoints
    ? [
        columns[1],
        columns[2],
        {
          name: "Story points",
          width: 13,
          render: (item) => subtaskPoints[item.key] ?? "—",
        },
        columns[3],
        columns[4],
      ]
    : columns;
  const id = useId();
  const { items, offset, controls, start } = usePage(ticket.links, 5);
  const [hidden, setHidden] = useState<string[]>([]);
  const { links } = ticket;
  if (!links.length) {
    return (
      <EmptyView
        compact
        kind="links"
        header="No linked work items in this snapshot."
      />
    );
  }
  const visible = fields.filter(({ name }) => !hidden.includes(name));
  const label = `${subtaskPoints ? "Subtasks" : "Linked work items"} for ${ticket.key}`;
  const menu = (
    <DropdownMenu<HTMLButtonElement>
      placement="bottom-end"
      menuLabel="Visible columns"
      trigger={({ triggerRef, ...props }) => (
        <IconButton
          {...props}
          ref={triggerRef}
          label={`Choose columns for ${ticket.key}`}
          icon={ColumnsIcon}
          appearance="subtle"
          spacing="compact"
        />
      )}
    >
      <DropdownItemCheckboxGroup title="Visible columns" id={id}>
        {fields
          .filter(({ name }) => name !== "Work")
          .map(({ name }) => (
            <DropdownItemCheckbox
              id={id + name}
              key={name}
              isSelected={!hidden.includes(name)}
              onClick={() =>
                setHidden((previous) =>
                  previous.includes(name)
                    ? previous.filter((field) => field !== name)
                    : [...previous, name],
                )
              }
            >
              {name}
            </DropdownItemCheckbox>
          ))}
      </DropdownItemCheckboxGroup>
    </DropdownMenu>
  );
  return (
    <div className="linked-work scroll-mt-28" ref={start}>
      <div className="overflow-x-auto">
        <DynamicTableStateless
          label={label}
          totalRows={links.length}
          isFixedSize
          head={{
            cells: [
              ...visible.map(({ name, width }) => ({
                key: name,
                content: name,
                width,
              })),
              { key: "columns", content: menu },
            ],
          }}
          rows={(expanded ? links : items).map((item, index) => ({
            key: `${item.key}-${offset + index}`,
            cells: visible.map(({ name, render }, column) => ({
              key: name,
              content: render(item),
              colSpan: column === visible.length - 1 ? 2 : 1,
            })),
          }))}
        />
      </div>
      {links.length > 5 && (
        <div className="border-t px-3 pb-2">
          {subtaskPoints ? (
            <Button
              appearance="subtle"
              spacing="compact"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? "Show fewer subtasks" : "Show more subtasks"} ·{" "}
              {expanded ? links.length : items.length} of {links.length}
            </Button>
          ) : (
            <PageControls {...controls} label={label} noun="link" />
          )}
        </div>
      )}
    </div>
  );
};
