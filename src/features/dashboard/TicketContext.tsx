import IconButton from "@atlaskit/button/icon/button";
import AtlaskitComment, { CommentAuthor } from "@atlaskit/comment";
import Lozenge from "@atlaskit/lozenge";
import { Box, Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import type { ReactNode } from "react";
import {
  ExternalLinkIcon,
  ProjectStatusIcon,
  ReplyIcon,
  SearchIcon,
} from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { useDashboard } from "./context";
import { EvidenceBadge } from "./EvidenceBadge";
import { FormattedText } from "./FormattedText";
import { ProfileAvatar } from "./ProfileAvatar";
import { useJiraLink } from "./useJiraLink";

export const JiraLink = ({
  issue,
  commentId,
  label,
  compact = false,
}: {
  issue: string;
  commentId?: string;
  label: string;
  compact?: boolean;
}) => {
  const { sample, error, open } = useJiraLink(issue, commentId);
  if (sample) return <span>{label}</span>;
  return (
    <span>
      <Pressable data-link="jira" onClick={open}>
        {label}
        {!compact && (
          <>
            {" "}
            <ExternalLinkIcon label="Open in Jira" size="small" />
          </>
        )}
      </Pressable>
      {error && (
        <span className="ml-1 text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </span>
  );
};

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

export const CommentList = ({
  notes,
  issue,
  sources,
  anchor = false,
  statusById,
  threaded = false,
  inTicket = false,
}: {
  notes: Note[];
  issue: string;
  sources: Map<string, string[]>;
  anchor?: boolean;
  statusById?: ReadonlyMap<string, string>;
  threaded?: boolean;
  inTicket?: boolean;
}) => {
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
        inTicket={inTicket}
        connected={connected}
        status={statusById?.get(note.id)}
      />
    );
  });
};

const commentDate = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const ReplyInJira = ({ issue, id }: { issue: string; id: string }) => {
  const { sample, open, error } = useJiraLink(issue, id);
  if (sample) return null;
  return (
    <div className="mt-1 flex items-center gap-2">
      <Tooltip content="Reply in Jira" tag="span">
        <IconButton
          label={`Reply to #${id} in Jira`}
          icon={ReplyIcon}
          appearance="subtle"
          spacing="compact"
          onClick={open}
        />
      </Tooltip>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
};

const Comment = ({
  inTicket,
  comment,
  connected,
  issue,
  signals,
  anchor,
  status,
}: {
  comment: Note;
  inTicket: boolean;
  connected: boolean;
  issue: string;
  signals?: string[];
  anchor: boolean;
  status?: string;
}) => {
  const { activityDate, snapshot } = useDashboard();
  const { reply } = comment;
  return (
    <article
      id={anchor ? `trackit-note-${comment.id}` : undefined}
      tabIndex={-1}
      className="ticket-comment"
      data-reply={connected || undefined}
    >
      <AtlaskitComment
        avatar={
          <ProfileAvatar
            kind="comments"
            id={comment.id}
            size={inTicket || connected ? "small" : "medium"}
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
            <time dateTime={comment.at} title={activityDate(comment.at)}>
              {inTicket
                ? commentDate.format(new Date(comment.at))
                : activityDate(comment.at)}
            </time>
            {status && <span>{status}</span>}
            <JiraLink
              issue={issue}
              commentId={comment.id}
              label={`#${comment.id}`}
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
            {(comment.statusUpdate || comment.answeredBy || signals) && (
              // biome-ignore lint/a11y/useSemanticElements: This labels evidence badges outside a form.
              <div
                role="group"
                aria-label={signals ? "Pending evidence" : "Comment category"}
                className="mt-1 mb-2 flex flex-wrap items-center gap-1.5"
              >
                {comment.answeredBy && (
                  <Tooltip
                    content="A reply contains an answer. Other points may still be open."
                    tag="span"
                  >
                    <Lozenge appearance="success" maxWidth="100%">
                      Answered · #{comment.answeredBy}
                    </Lozenge>
                  </Tooltip>
                )}
                {comment.statusUpdate && (
                  <Lozenge
                    appearance="accent-teal"
                    iconBefore={ProjectStatusIcon}
                  >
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
            <div className="comment-text">
              <FormattedText
                document={
                  inTicket
                    ? snapshot?.commentDocuments?.[comment.id]
                    : undefined
                }
                fallback={
                  <p
                    dir="auto"
                    className="whitespace-pre-wrap [overflow-wrap:anywhere]"
                  >
                    {commentText(comment)}
                  </p>
                }
              />
            </div>
            {inTicket && <ReplyInJira issue={issue} id={comment.id} />}
          </>
        }
      />
    </article>
  );
};
