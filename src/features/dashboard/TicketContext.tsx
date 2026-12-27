import { ExternalLinkIcon, LinkIcon } from "@/lib/icons";
import Avatar from "@atlaskit/avatar";
import AtlaskitComment, { CommentAuthor } from "@atlaskit/comment";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import { StatusBadge } from "./Status";
import { useState } from "react";
import { openIssue, errorMessage } from "@/services/workspace";
import { useDashboard } from "./context";
import type { Ticket } from "@/types/workspace";

export function JiraLink({
  issue,
  commentId,
  label,
}: {
  issue: string;
  commentId?: string;
  label: string;
}) {
  const [error, setError] = useState("");
  const { sample } = useDashboard();
  if (sample) return <span>{label}</span>;
  return (
    <span>
      <Pressable
        data-link="jira"
        onClick={() =>
          openIssue(issue, commentId).catch((err) =>
            setError(errorMessage(err)),
          )
        }
      >
        {label} <ExternalLinkIcon label="Open in Jira" size="small" />
      </Pressable>
      {error && (
        <span className="ml-1 text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

export function Comment({
  comment,
  issue,
  signals,
  anchor = false,
}: {
  comment: Ticket["comments"][number];
  issue: string;
  signals?: string[];
  anchor?: boolean;
}) {
  const { activityDate } = useDashboard();
  return (
    <article
      id={anchor ? "trackit-note-" + comment.id : undefined}
      tabIndex={-1}
      className="ticket-comment"
    >
      <AtlaskitComment
        avatar={<Avatar size="medium" name={comment.author} />}
        author={
          <CommentAuthor>
            <bdi>{comment.author}</bdi>
          </CommentAuthor>
        }
        time={
          <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <time dateTime={comment.at}>{activityDate(comment.at)}</time>
            <JiraLink
              issue={issue}
              commentId={comment.id}
              label={"#" + comment.id}
            />
          </span>
        }
        headingLevel="4"
        shouldHeaderWrap
        content={
          <>
            {signals && (
              <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Lozenge appearance="information">
                  Pending reason source
                </Lozenge>
                <span className="text-xs text-muted-foreground">
                  {signals.join(" · ")}
                </span>
              </div>
            )}
            <p
              dir="auto"
              className="whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {comment.text || "No text in this comment."}
            </p>
          </>
        }
      />
    </article>
  );
}

export function Relationship({ item }: { item: Ticket["links"][number] }) {
  return (
    <div className="relationship flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <LinkIcon label="" size="small" />
      <span className="text-muted-foreground">{item.relation}</span>
      <JiraLink issue={item.key} label={item.key} />
      <bdi className="min-w-0 [overflow-wrap:anywhere]">{item.title}</bdi>
      {item.status && <StatusBadge status={item.status} />}
    </div>
  );
}
