import Tooltip from "@atlaskit/tooltip";
import {
  BugIcon,
  EpicIcon,
  StoryIcon,
  SubtasksIcon,
  TaskIcon,
  WorkItemIcon,
} from "@/lib/icons";
import { type Item, issueType } from "./issueType";

const icons = new Map([
  ["bug", BugIcon],
  ["task", TaskIcon],
  ["story", StoryIcon],
  ["epic", EpicIcon],
]);

export const IssueTypeIcon = ({ item }: { item: Item }) => {
  const { label, type, subtask } = issueType(item);
  const Icon = subtask ? SubtasksIcon : (icons.get(type) ?? WorkItemIcon);
  return (
    <Tooltip content={label} tag="span">
      <span className="issue-type" data-type={type}>
        <Icon label={label} color="currentColor" />
      </span>
    </Tooltip>
  );
};
