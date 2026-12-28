import Tooltip from "@atlaskit/tooltip";
import {
  BugIcon,
  EpicIcon,
  StoryIcon,
  SubtasksIcon,
  TaskIcon,
  WorkItemIcon,
} from "@/lib/icons";
import type { Ticket } from "@/types/workspace";

const icons = new Map([
  ["bug", BugIcon],
  ["task", TaskIcon],
  ["story", StoryIcon],
  ["epic", EpicIcon],
]);

type Item = Pick<Ticket, "issueType" | "subtask">;

function issueType(item: Item) {
  const name = item.issueType?.trim();
  const type = name?.toLowerCase() ?? "";
  const standardName = /^sub[- ]?task$/.test(type);
  const subtask = item.subtask ?? standardName;
  const Icon = subtask ? SubtasksIcon : (icons.get(type) ?? WorkItemIcon);
  let label = name || "Issue type unavailable";
  if (subtask) label = name && !standardName ? `Subtask · ${name}` : "Subtask";
  return { Icon, label, type: subtask ? "subtask" : type };
}

export function issueTypeLabel(item: Item) {
  return issueType(item).label;
}

export function IssueTypeIcon({ item }: { item: Item }) {
  const { Icon, label, type } = issueType(item);
  return (
    <Tooltip content={label} tag="span">
      <span className="issue-type" data-type={type}>
        <Icon label={label} color="currentColor" />
      </span>
    </Tooltip>
  );
}
