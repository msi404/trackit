import EmptyState, { type EmptyStateProps } from "@atlaskit/empty-state";
import Tile from "@atlaskit/tile";
import { token } from "@atlaskit/tokens";
import {
  BugIcon,
  ClockIcon,
  CommentIcon,
  InsightsIcon,
  LinkIcon,
  ProjectIcon,
  ScorecardIcon,
  SearchIcon,
  SprintIcon,
  WorkItemsIcon,
} from "@/lib/icons";

const icons = {
  tickets: WorkItemsIcon,
  reports: InsightsIcon,
  sprint: SprintIcon,
  time: ClockIcon,
  comments: CommentIcon,
  links: LinkIcon,
  search: SearchIcon,
  projects: ProjectIcon,
  bugs: BugIcon,
  kpi: ScorecardIcon,
};

type Props = Pick<
  EmptyStateProps,
  "header" | "description" | "primaryAction" | "isLoading"
> & {
  kind: keyof typeof icons;
  compact?: boolean;
};

export const EmptyView = ({ kind, compact = false, ...props }: Props) => {
  const Icon = icons[kind];
  return (
    <div
      className="empty-view flex w-full min-w-0 flex-1 items-center justify-center"
      data-compact={compact}
    >
      <EmptyState
        {...props}
        headingLevel={compact ? 4 : 3}
        headingSize={compact ? "xsmall" : "medium"}
        width={compact ? "narrow" : "wide"}
        renderImage={() => (
          <div className={compact ? "mb-2" : "mb-4"} aria-hidden="true">
            <Tile
              label=""
              size={compact ? "medium" : "xlarge"}
              backgroundColor="color.background.accent.blue.subtlest"
              isInset
            >
              <Icon label="" color={token("color.icon.information")} />
            </Tile>
          </div>
        )}
      />
    </div>
  );
};
