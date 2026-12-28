import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Pressable } from "@atlaskit/primitives/compiled";
import Badge from "@atlaskit/badge";
import { LinkedStack } from "./LinkedStack";
import { AddIcon, ClockIcon, LinkIcon, MinusIcon } from "@/lib/icons";
import { currentVisit } from "../activity";
import { VisitTimeline } from "./VisitTimeline";
import { Duration } from "../Duration";
import { IssueTypeIcon } from "../IssueTypeIcon";
import { StatusBadge } from "../Status";
import type { TreeNode } from "./layout";

type CardProps = Pick<NodeProps<TreeNode>, "id" | "data">;

function Content({ data }: Pick<CardProps, "data">) {
  switch (data.kind) {
    case "notice":
      return (
        <span role="status" className="text-[13px]">
          {data.message}
          {data.retryKey && (
            <strong className="block text-link">Try again</strong>
          )}
        </span>
      );
    case "ticket": {
      const { ticket } = data;
      return (
        <>
          <span className="flex items-center justify-between gap-2">
            <span className="inline-flex shrink-0 items-center gap-1.5">
              <IssueTypeIcon item={ticket} />
              <strong className="text-link">{ticket.key}</strong>
            </span>
            <StatusBadge status={currentVisit(ticket).status} />
          </span>
          <bdi className="line-clamp-2 text-[15px] font-semibold leading-5">
            {ticket.title}
          </bdi>
          <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <ClockIcon label="" size="small" />
            <Duration ms={ticket.totalMs} /> total
          </span>
        </>
      );
    }
    case "branch": {
      const Icon = data.branch === "history" ? ClockIcon : LinkIcon;
      const Toggle = data.expanded ? MinusIcon : AddIcon;
      return (
        <>
          <Icon label="" color="currentColor" />
          <strong>
            {data.branch === "history" ? "Status history" : "Linked work"}
          </strong>
          <Badge max={false}>{data.count}</Badge>
          {data.count > 0 && (
            <Toggle label="" size="small" color="currentColor" />
          )}
        </>
      );
    }
  }
}

// React Flow translates the wrapper on every drag frame. Only the ID and
// content affect the card, including its charts and scrollable lists.
export const TreeCard = memo(
  function TreeCard({ id, data }: CardProps) {
    if (data.kind === "related") return <LinkedStack id={id} data={data} />;
    if (data.kind === "timeline")
      return (
        <>
          <Handle type="target" position={Position.Left} />
          <VisitTimeline id={id} data={data} />
        </>
      );
    const branch = data.kind === "branch" ? data : null;
    const empty =
      branch?.count === 0 || (data.kind === "notice" && !data.retryKey);
    return (
      <>
        {data.kind !== "ticket" && (
          <Handle type="target" position={Position.Left} />
        )}
        <Pressable
          id={"tree-" + id}
          data-kind={data.kind}
          data-branch={branch?.branch}
          aria-expanded={branch && !empty ? branch.expanded : undefined}
          isDisabled={empty}
        >
          <Content data={data} />
        </Pressable>
        {(data.kind === "ticket" || branch) && (
          <Handle
            type="source"
            position={Position.Right}
            className={branch && !branch.expanded ? "invisible" : undefined}
          />
        )}
      </>
    );
  },
  (before, after) => before.id === after.id && before.data === after.data,
);
