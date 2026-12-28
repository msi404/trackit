import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import { useState } from "react";
import type { Ticket } from "@/types/workspace";
import type { ActivityGroup } from "./activity";
import { useDashboard } from "./context";
import { PagedList } from "./Pagination";
import { Comment, JiraLink } from "./TicketContext";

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
  return (
    <section aria-label="Pending analysis" className="reason-note mt-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Lozenge appearance="discovery">Suggested</Lozenge>
        <strong>{visit.reason}</strong>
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
                <span>
                  Likely area <strong>{visit.area}</strong>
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

export function Discussion({
  group,
  ticket,
  sources,
  fullHistory = false,
  paginate = false,
}: {
  group: ActivityGroup;
  ticket: Ticket;
  sources: Map<string, string[]>;
  fullHistory?: boolean;
  paginate?: boolean;
}) {
  const { visit, comments, cited } = group;
  // In a filtered view a source from a different status may be off screen.
  // Merge by ID there only. In full history, jump to the original posting.
  const visible =
    fullHistory || !cited.length
      ? comments
      : Array.from(
          new Map(
            [...comments, ...cited].map((note) => [note.id, note]),
          ).values(),
        ).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const renderComments = (notes: Ticket["comments"]) =>
    notes.map((note) => (
      <Comment
        key={note.id}
        comment={note}
        issue={ticket.key}
        signals={sources.get(note.id)}
        anchor={fullHistory}
      />
    ));
  return (
    <>
      {visit.reason && (
        <Review issue={ticket.key} group={group} fullHistory={fullHistory} />
      )}
      {paginate ? (
        <PagedList
          items={visible}
          noun="comment"
          label={"Discussion for " + ticket.key + " at " + visit.at}
        >
          {renderComments}
        </PagedList>
      ) : (
        renderComments(visible)
      )}
    </>
  );
}
