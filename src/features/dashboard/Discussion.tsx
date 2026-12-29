import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import { useState } from "react";
import type { Ticket } from "@/types/workspace";
import type { ActivityGroup, PendingActivity } from "./activity";
import { useDashboard } from "./context";
import { PagedList } from "./Pagination";
import { CommentList, JiraLink } from "./TicketContext";
import { EvidenceBadge } from "./EvidenceBadge";

function SourceLinks({ notes }: { notes: Ticket["comments"] }) {
  const { activityDate } = useDashboard();
  const [expanded, setExpanded] = useState(false);
  const hidden = notes.length > 3 && !expanded;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="font-medium text-muted-foreground">Sources</span>
      {(hidden ? notes.slice(0, 3) : notes).map((note) => (
        <Tooltip key={note.id} content={activityDate(note.at)} tag="span">
          <Pressable
            data-link="source"
            aria-label={`Show source #${note.id} in history · ${note.author} · ${activityDate(note.at)}`}
            onClick={() =>
              document.getElementById("trackit-note-" + note.id)?.focus()
            }
          >
            <bdi>{note.author}</bdi> #{note.id}
          </Pressable>
        </Tooltip>
      ))}
      {notes.length > 3 && (
        <Button
          appearance="subtle"
          spacing="compact"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {hidden ? "Show " + (notes.length - 3) + " more" : "Show less"}
        </Button>
      )}
    </div>
  );
}

function Review({
  issue,
  group: { visit, cited },
  fullHistory,
}: {
  issue: string;
  group: ActivityGroup;
  fullHistory: boolean;
}) {
  const { missingComments } = useDashboard();
  const unavailable = missingComments.includes(issue);
  const count = visit.reviewedCount;
  if (!visit.reason) return null;
  return (
    <section aria-label="Pending analysis" className="reason-note mt-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Lozenge appearance="discovery">Suggested</Lozenge>
        <strong className="text-base">{visit.reason}</strong>
        {!unavailable && count > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {cited.length} cited · {count}{" "}
            {count === 1 ? "comment" : "comments"} reviewed
          </span>
        )}
      </div>
      {unavailable ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Jira comments are unavailable for this snapshot.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm leading-5">
            {visit.explanation ??
              "No comment clearly explains this transition."}
          </p>
          {(visit.area || visit.relatedKeys.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {visit.area && (
                <span className="inline-flex items-center gap-1.5">
                  Likely area <EvidenceBadge label={visit.area} />
                </span>
              )}
              {visit.relatedKeys.map((key) => (
                <JiraLink key={key} issue={key} label={key} />
              ))}
            </div>
          )}
          {fullHistory && cited.length > 0 && <SourceLinks notes={cited} />}
        </>
      )}
    </section>
  );
}

type DiscussionProps = {
  group: ActivityGroup;
  ticket: Ticket;
  sources: Map<string, string[]>;
};

function visitComments({ comments, cited }: ActivityGroup) {
  // In a filtered view a source from a different status may be off screen.
  // Merge by ID there only. In full history, jump to the original posting.
  return !cited.length
    ? comments
    : Array.from(
        new Map(
          [...comments, ...cited].map((note) => [note.id, note]),
        ).values(),
      ).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function Discussion({
  group,
  ticket,
  sources,
  fullHistory = false,
}: DiscussionProps & { fullHistory?: boolean }) {
  return (
    <>
      <Review issue={ticket.key} group={group} fullHistory={fullHistory} />
      <CommentList
        notes={fullHistory ? group.comments : visitComments(group)}
        issue={ticket.key}
        sources={sources}
        anchor={fullHistory}
      />
    </>
  );
}

export function PendingEvidence({
  activity,
  index,
  ticket,
}: {
  activity: PendingActivity;
  index: number;
  ticket: Ticket;
}) {
  const { open, activityDate, missingComments } = useDashboard();
  const [view, select] = useState("default");
  const group = activity.groups[index];
  const { visit, cited } = group;
  // A comment in this interval may be evidence for a different Pending visit.
  const sources = new Map(
    visit.sources.map(({ commentId, signals }) => [commentId, signals]),
  );
  const unavailable = missingComments.includes(ticket.key);
  const context = visitComments(group);
  const primary = cited.length
    ? cited
    : context.length
      ? context
      : ticket.comments;
  const threads = Array.from(
    new Set(primary.map((note) => activity.threadById.get(note.id) ?? [note])),
  );
  const options = [
    {
      id: "default",
      label: cited.length
        ? "Cited"
        : context.length
          ? "This visit"
          : "All comments",
      notes: primary,
    },
  ];
  if (threads.some((thread) => thread.length > 1)) {
    options.push({
      id: "threads",
      label: "With replies",
      notes: threads.flat(),
    });
  }
  if (
    context.length > primary.length &&
    context.length < ticket.comments.length
  ) {
    options.push({ id: "visit", label: "Visit context", notes: context });
  }
  if (
    context.length &&
    (ticket.comments.length > primary.length || options.length > 1)
  ) {
    options.push({ id: "all", label: "All comments", notes: ticket.comments });
  }
  const selected = options.find((option) => option.id === view) ?? options[0];
  const list = { issue: ticket.key, sources, statusById: activity.statusById };
  const label = "Discussion for " + ticket.key + " at " + visit.at;
  return (
    <div className="px-4 pt-2 pb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <time dateTime={visit.at}>{activityDate(visit.at)}</time>
        {visit.relatedKeys.map((key) => (
          <JiraLink key={key} issue={key} label={key} />
        ))}
        <div className="ml-auto flex flex-wrap gap-1">
          {!unavailable && ticket.comments.length > 0 && (
            <Button
              appearance="subtle"
              spacing="compact"
              onClick={() => open(ticket, "comments")}
            >
              Open discussion
            </Button>
          )}
          <Button
            appearance="subtle"
            spacing="compact"
            onClick={() => open(ticket)}
          >
            View history
          </Button>
        </div>
      </div>
      <p className="mt-1">
        {unavailable
          ? "Jira comments are unavailable for this snapshot."
          : (visit.explanation ??
            "No comment clearly explains this transition.")}
      </p>
      {!unavailable && ticket.comments.length > 0 && (
        <>
          {!context.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              No comments during this visit. Showing the full ticket discussion.
            </p>
          )}
          {options.length > 1 && (
            <div
              role="group"
              aria-label="Comment view"
              className="mt-2 flex flex-wrap gap-1"
            >
              {options.map(({ id, label, notes }) => (
                <Button
                  key={id}
                  appearance="subtle"
                  spacing="compact"
                  isSelected={selected.id === id}
                  aria-pressed={selected.id === id}
                  onClick={() => select(id)}
                >
                  {label} ({notes.length})
                </Button>
              ))}
            </div>
          )}
          {selected.id === "threads" ? (
            <PagedList items={threads} noun="thread" label={label}>
              {(items) =>
                items.map((thread) => (
                  <CommentList
                    key={thread[0].id}
                    notes={thread}
                    {...list}
                    threaded
                  />
                ))
              }
            </PagedList>
          ) : (
            <PagedList
              key={selected.id}
              items={selected.notes}
              noun="comment"
              label={label}
            >
              {(items) => <CommentList notes={items} {...list} />}
            </PagedList>
          )}
        </>
      )}
    </div>
  );
}
