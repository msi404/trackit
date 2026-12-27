import { useId, useState, type ReactNode } from "react";
import Avatar from "@atlaskit/avatar";
import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import {
  DropdownItemCheckbox,
  DropdownItemCheckboxGroup,
} from "@atlaskit/dropdown-menu";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import Tooltip from "@atlaskit/tooltip";
import {
  BugIcon,
  ColumnsIcon,
  EpicIcon,
  PriorityHighIcon,
  PriorityHighestIcon,
  PriorityLowIcon,
  PriorityLowestIcon,
  PriorityMediumIcon,
  StoryIcon,
  SubtasksIcon,
  TaskIcon,
  WorkItemIcon,
} from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { StatusBadge } from "./Status";
import { JiraLink } from "./TicketContext";

type Item = Ticket["links"][number];
const previewSize = 5;
const issueTypes = new Map([
  ["bug", BugIcon],
  ["task", TaskIcon],
  ["sub-task", SubtasksIcon],
  ["story", StoryIcon],
  ["epic", EpicIcon],
]);
const priorities = new Map([
  ["highest", PriorityHighestIcon],
  ["high", PriorityHighIcon],
  ["medium", PriorityMediumIcon],
  ["low", PriorityLowIcon],
  ["lowest", PriorityLowestIcon],
]);
const unavailable = <span className="text-muted-foreground">Unavailable</span>;

function Work({ item }: { item: Item }) {
  const type = item.issueType?.toLowerCase() ?? "";
  const Icon = issueTypes.get(type) ?? WorkItemIcon;
  return (
    <div className="flex items-center gap-1.5">
      <Tooltip content={item.issueType ?? "Work item"} tag="span">
        <span className="linked-type" data-type={type}>
          <Icon label={item.issueType ?? "Work item"} color="currentColor" />
        </span>
      </Tooltip>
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
}

function Priority({ value }: { value: Item["priority"] }) {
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
}

function Assignee({ name }: { name: Item["assignee"] }) {
  if (!name) return unavailable;
  if (name === "Unassigned")
    return <span className="text-muted-foreground">{name}</span>;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
  return (
    <Tooltip content={name} tag="span">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="shrink-0">
          <Avatar size="small">
            <span className="linked-initials">{initials}</span>
          </Avatar>
        </span>
        <bdi className="truncate">{name}</bdi>
      </span>
    </Tooltip>
  );
}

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
    render: (item) => <Assignee name={item.assignee} />,
  },
  {
    name: "Status",
    width: 13,
    render: ({ status }) =>
      status ? (
        <Tooltip content={status} tag="span">
          <StatusBadge status={status} />
        </Tooltip>
      ) : (
        unavailable
      ),
  },
];

export function LinkedWorkItems({ ticket }: { ticket: Ticket }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const { links } = ticket;
  if (!links.length) {
    return (
      <p className="text-muted-foreground">
        No linked work items in this snapshot.
      </p>
    );
  }
  const visible = columns.filter(({ name }) => !hidden.includes(name));
  const items = expanded ? links : links.slice(0, previewSize);
  const label = "Linked work items for " + ticket.key;
  const menu = (
    <DropdownMenu<HTMLButtonElement>
      placement="bottom-end"
      menuLabel="Visible columns"
      trigger={({ triggerRef, ...props }) => (
        <IconButton
          {...props}
          ref={triggerRef}
          label={"Choose columns for " + ticket.key}
          icon={ColumnsIcon}
          appearance="subtle"
          spacing="compact"
        />
      )}
    >
      <DropdownItemCheckboxGroup title="Visible columns" id={id}>
        {columns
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
    <div className="linked-work">
      <div className="overflow-x-auto" id={id + "-rows"}>
        <DynamicTableStateless
          label={label}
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
          rows={items.map((item, index) => ({
            key: item.key + "-" + index,
            cells: visible.map(({ name, render }, column) => ({
              key: name,
              content: render(item),
              colSpan: column === visible.length - 1 ? 2 : 1,
            })),
          }))}
        />
      </div>
      {links.length > previewSize && (
        <div className="border-t px-1 py-1">
          <Button
            appearance="subtle"
            spacing="compact"
            aria-controls={id + "-rows"}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show fewer" : "Show more"} linked work items ·{" "}
            {items.length} of {links.length}
          </Button>
        </div>
      )}
    </div>
  );
}
