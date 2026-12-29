import { ExternalLinkIcon, ProjectStatusIcon, SearchIcon } from "@/lib/icons";
import { ProfileAvatar } from "./ProfileAvatar";
import AtlaskitComment, { CommentAuthor } from "@atlaskit/comment";
import Lozenge from "@atlaskit/lozenge";
import { Box, Pressable } from "@atlaskit/primitives/compiled";
import { useState, type ReactNode } from "react";
import { openIssue, errorMessage } from "@/services/workspace";
import { useDashboard } from "./context";
import type { Ticket } from "@/types/workspace";
import { EvidenceBadge } from "./EvidenceBadge";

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

type Note = Ticket["comments"][number];

function commentText({ text, mentions }: Note) {
  if (!mentions?.length) return text || "No text in this comment.";
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of mentions) {
    if (start < cursor || end <= start || end > text.length) continue;
    parts.push(
      text.slice(cursor, start),
      <Box as="mark" backgroundColor="color.background.neutral" key={start}>
        <bdi>{text.slice(start, end)}</bdi>
      </Box>,
    );
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function CommentList({
  notes,
  issue,
  sources,
  anchor = false,
  statusById,
  threaded = false,
}: {
  notes: Note[];
  issue: string;
  sources: Map<string, string[]>;
  anchor?: boolean;
  statusById?: ReadonlyMap<string, string>;
  threaded?: boolean;
}) {
  // A thread view already groups replies. Chronological lists only connect
  // consecutive comments so the line never crosses unrelated posts.
  let root: string | undefined;
  return notes.map((note, index) => {
    const parent = note.reply?.id;
    const connected = threaded
      ? index > 0
      : !!parent && (parent === root || parent === notes[index - 1]?.id);
    if (!connected) root = note.id;
    return (
      <Comment
        key={note.id}
        comment={note}
        issue={issue}
        signals={sources.get(note.id)}
        anchor={anchor}
        connected={connected}
        status={statusById?.get(note.id)}
      />
    );
  });
}

function Comment({
  comment,
  connected,
  issue,
  signals,
  anchor,
  status,
}: {
  comment: Note;
  connected: boolean;
  issue: string;
  signals?: string[];
  anchor: boolean;
  status?: string;
}) {
  const { activityDate } = useDashboard();
  const { reply } = comment;
  return (
    <article
      id={anchor ? "trackit-note-" + comment.id : undefined}
      tabIndex={-1}
      className="ticket-comment"
      data-reply={connected || undefined}
    >
      <AtlaskitComment
        avatar={
          <ProfileAvatar
            kind="comments"
            id={comment.id}
            size={connected ? "small" : "medium"}
            name={comment.author}
          />
        }
        author={
          <CommentAuthor>
            <bdi>{comment.author}</bdi>
          </CommentAuthor>
        }
        time={
          <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <time dateTime={comment.at}>{activityDate(comment.at)}</time>
            {status && <span>{status}</span>}
            <JiraLink
              issue={issue}
              commentId={comment.id}
              label={"#" + comment.id}
            />
            {reply && (
              <span>
                {reply.inferred ? "Likely reply to" : "Reply to"} #{reply.id}
              </span>
            )}
          </span>
        }
        headingLevel="4"
        shouldHeaderWrap
        content={
          <>
            {(comment.statusUpdate || signals) && (
              <div
                role="group"
                aria-label={signals ? "Pending evidence" : "Comment category"}
                className="mt-1 mb-2 flex flex-wrap items-center gap-1.5"
              >
                {comment.statusUpdate && (
                  <Lozenge appearance="accent-teal" iconBefore={ProjectStatusIcon}>
                    Status
                  </Lozenge>
                )}
                {signals && (
                  <Lozenge appearance="information" iconBefore={SearchIcon}>
                    Pending reason source
                  </Lozenge>
                )}
                {signals?.map((signal) => (
                  <EvidenceBadge key={signal} label={signal} />
                ))}
              </div>
            )}
            <p
              dir="auto"
              className="whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {commentText(comment)}
            </p>
          </>
        }
      />
    </article>
  );
}
