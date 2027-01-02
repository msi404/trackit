import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import { useState } from "react";
import type { Ticket } from "@/types/workspace";
import type { ActivityGroup, PendingActivity } from "./activity";
import { useDashboard } from "./context";
import { EvidenceBadge } from "./EvidenceBadge";
import { PagedList } from "./Pagination";
import { CommentList, JiraLink } from "./TicketContext";
import { usePendingEvidence, visitComments } from "./usePendingEvidence";

const OutcomeBadge = ({ label }: { label: "Resolved" | "Answered" }) => (
  <span className="pending-outcome">
    <Lozenge appearance="accent-green">{label}</Lozenge>
  </span>
);

export const VisitOutcome = ({
  visit,
  details = false,
}: {
  visit: Ticket["visits"][number];
  details?: boolean;
}) => {
  const { activityDate } = useDashboard();
  const answer = visit.sources.find((source) =>
    source.signals.includes("Answer"),
  );
  if (!visit.resolvedAt && !answer) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {visit.resolvedAt && (
        <>
          <OutcomeBadge label="Resolved" />
          {details && (
            <span>
              Ticket moved to Done ·{" "}
              <time dateTime={visit.resolvedAt}>
                {activityDate(visit.resolvedAt)}
              </time>
            </span>
          )}
        </>
      )}
      {answer && (
        <>
          <OutcomeBadge label="Answered" />
          {details && (
            <span>
              Reply #{answer.commentId} contains an answer. Other points may
              still be open.
            </span>
          )}
        </>
      )}
    </span>
  );
};

const SourceLinks = ({ notes }: { notes: Ticket["comments"] }) => {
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
              document.getElementById(`trackit-note-${note.id}`)?.focus()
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
          {hidden ? `Show ${notes.length - 3} more` : "Show less"}
        </Button>
      )}
    </div>
  );
};

const Review = ({
  issue,
  group: { visit, cited },
  fullHistory,
}: {
  issue: string;
  group: ActivityGroup;
  fullHistory: boolean;
}) => {
  const { missingComments } = useDashboard();
  const unavailable = missingComments.includes(issue);
  const count = visit.reviewedCount;
  if (!visit.reason) return null;
  return (
    <section aria-label="Pending analysis" className="reason-note mt-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Lozenge appearance="discovery">Suggested</Lozenge>
        <strong className="text-base">{visit.reason}</strong>
        <VisitOutcome visit={visit} details />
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
};

type DiscussionProps = {
  group: ActivityGroup;
  ticket: Ticket;
  sources: Map<string, string[]>;
};

export const Discussion = ({
  group,
  ticket,
  sources,
  fullHistory = false,
  inTicket = false,
}: DiscussionProps & { fullHistory?: boolean; inTicket?: boolean }) => {
  return (
    <>
      <Review issue={ticket.key} group={group} fullHistory={fullHistory} />
      <CommentList
        notes={fullHistory ? group.comments : visitComments(group)}
        issue={ticket.key}
        sources={sources}
        anchor={fullHistory}
        inTicket={inTicket}
      />
    </>
  );
};

export const VisitEvidence = ({
  activity,
  index,
  ticket,
}: {
  activity: PendingActivity;
  index: number;
  ticket: Ticket;
}) => {
  const {
    open,
    activityDate,
    select,
    visit,
    context,
    threads,
    unavailable,
    options,
    selected,
    list,
    label,
  } = usePendingEvidence(activity, index, ticket);
  return (
    <div className="px-4 pt-2 pb-4">
      <VisitOutcome visit={visit} details />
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
      {unavailable ? (
        <p className="mt-1">Jira comments are unavailable for this snapshot.</p>
      ) : visit.reason ? (
        <p className="mt-1">
          {visit.explanation ?? "No comment clearly explains this transition."}
        </p>
      ) : !ticket.comments.length ? (
        <p className="mt-1">No comments were posted during this visit.</p>
      ) : null}
      {!unavailable && ticket.comments.length > 0 && (
        <>
          {!context.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              No comments during this visit. Showing the full ticket discussion.
            </p>
          )}
          {options.length > 1 && (
            // biome-ignore lint/a11y/useSemanticElements: Buttons switch views outside a form.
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
};
