import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Pressable } from "@atlaskit/primitives/compiled";
import Badge from "@atlaskit/badge";
import { LinkedStack } from "./LinkedStack";
import { AddIcon, ClockIcon, LinkIcon, MinusIcon } from "@/lib/icons";
import { currentVisit } from "../activity";
import { VisitTimeline } from "./VisitTimeline";
import { Duration } from "../Duration";
import { StatusBadge } from "../Status";
import type { TreeNode } from "./layout";

function Content({ data }: NodeProps<TreeNode>) {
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
            <strong className="shrink-0 text-link">{ticket.key}</strong>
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

export function TreeCard(props: NodeProps<TreeNode>) {
  const { data } = props;
  if (data.kind === "related") return <LinkedStack id={props.id} data={data} />;
  if (data.kind === "timeline")
    return (
      <>
        <Handle type="target" position={Position.Left} />
        <VisitTimeline id={props.id} data={data} />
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
        id={"tree-" + props.id}
        data-kind={data.kind}
        data-branch={branch?.branch}
        aria-expanded={branch && !empty ? branch.expanded : undefined}
        isDisabled={empty}
      >
        <Content {...props} />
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
}
