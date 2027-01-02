import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { EmptyView } from "@/components/EmptyView";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { ChevronRightIcon } from "@/lib/icons";
import { errorMessage } from "@/services/workspace";
import type { SprintEvidence } from "@/types/kpi";
import type { Reason, Snapshot, Ticket } from "@/types/workspace";
import { useDashboard } from "../context";
import { EvidenceDialog, ReasonTag } from "../EvidenceDialog";
import { PagedList } from "../Pagination";
import { useReturnReview } from "./useReturnReview";

type ReturnEvent = NonNullable<SprintEvidence["returns"]>[number];
const returnCounts = {
  Review: "reviewReturns",
  Qa: "qaReturns",
} as const;

const returnLabels = {
  Review: { text: "Code review", appearance: "information" },
  Qa: { text: "QA", appearance: "information" },
  Environment: { text: "Environment · excluded", appearance: "neutral" },
  ToDo: { text: "To Do · excluded", appearance: "neutral" },
} as const satisfies Record<
  ReturnEvent["kind"],
  {
    text: string;
    appearance: "information" | "neutral";
  }
>;

export const SprintReturns = ({ evidence }: { evidence: SprintEvidence }) => {
  const { report, activityDate, snapshot } = useDashboard();
  const { start, through, returns, outside } = evidence;
  if (!returns || !snapshot) return null;
  const groups = [
    { id: "during", name: "During sprint", events: returns },
    { id: "before", name: "Before sprint", events: outside?.before ?? [] },
    { id: "after", name: "After sprint", events: outside?.after ?? [] },
  ].filter((group) => group.id === "during" || group.events.length);
  return (
    <div className="w-full text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
        <strong>{report.name}</strong>
        {start && through && (
          <span className="text-muted-foreground">
            <time dateTime={start}>{activityDate(start)}</time> –{" "}
            <time dateTime={through}>{activityDate(through)}</time>
          </span>
        )}
      </div>
      {groups.length === 1 ? (
        <ReturnList events={returns} snapshot={snapshot} />
      ) : (
        <div className="mt-3">
          <Tabs
            id="return-dates"
            key={groups.map((g) => g.id).join("-")}
            shouldUnmountTabPanelOnChange
          >
            <SegmentedTabList>
              {groups.map(({ id, name, events }) => (
                <Tab key={id}>
                  {name} ({events.length})
                </Tab>
              ))}
            </SegmentedTabList>
            {groups.map(({ id, events }) => (
              <TabPanel key={id}>
                <ReturnList
                  events={events}
                  outside={id !== "during"}
                  snapshot={snapshot}
                />
              </TabPanel>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  );
};

const ReturnList = ({
  snapshot,
  events,
  outside = false,
}: {
  snapshot: Snapshot;
  events: ReturnEvent[];
  outside?: boolean;
}) => {
  const { report, open, activityDate } = useDashboard();
  const review = useReturnReview(snapshot);
  const card = snapshot.kpi;
  const tickets = new Map(report.tickets.map((ticket) => [ticket.key, ticket]));
  return (
    <div className="w-full pt-3">
      {outside ? (
        <p className="mb-2 text-muted-foreground">
          These returns are outside {report.name} and excluded from its
          automatic Quality score.
        </p>
      ) : !events.length ? (
        <EmptyView
          compact
          kind="tickets"
          header={`No code review or QA returns during ${report.name} as of this snapshot.`}
        />
      ) : (
        card &&
        (["Review", "Qa"] as const).map((kind) => {
          const field = returnCounts[kind];
          if (card.inputs[field] === card.baseline[field]) return null;
          return (
            <p key={kind} className="mb-2 text-muted-foreground" role="status">
              {returnLabels[kind].text} returns use a manual total. To apply
              exclusions, set this field to {card.baseline[field]} in Review
              inputs.
            </p>
          );
        })
      )}
      <PagedList items={events} label="Sprint returns" noun="return">
        {(page, offset) =>
          page.map((event, index) => {
            const ticket = tickets.get(event.key);
            const source = event.source;
            const visit = source && ticket?.visits[source.visitIndex];
            return (
              <div
                key={
                  source?.id ??
                  [
                    event.key,
                    event.at,
                    event.from,
                    event.to,
                    offset + index,
                  ].join("/")
                }
                className="return-row flex items-center border-b"
              >
                {ticket ? (
                  <Button spacing="compact" onClick={() => open(ticket)}>
                    {event.key}
                  </Button>
                ) : (
                  event.key
                )}
                {source && ticket && visit ? (
                  <Pressable
                    data-return-summary=""
                    aria-haspopup="dialog"
                    aria-label={`Review evidence for ${event.key} · ${visit.reason ?? event.to} · ${event.from} → ${event.to} · ${returnLabels[event.kind].text}${event.excluded ? " · excluded by you" : ""} · ${activityDate(event.at)}`}
                    onClick={() => review.select(source.id)}
                  >
                    <ReturnSummary event={event} reason={visit.reason} />
                    <span className="ml-auto inline-flex items-center gap-3 text-muted-foreground">
                      <time dateTime={event.at}>{activityDate(event.at)}</time>
                      <ChevronRightIcon label="" />
                    </span>
                  </Pressable>
                ) : (
                  <div className="flex flex-1 flex-wrap items-center gap-3 py-2 pl-3">
                    <ReturnSummary event={event} />
                    <time
                      dateTime={event.at}
                      className="ml-auto text-muted-foreground"
                    >
                      {activityDate(event.at)}
                    </time>
                  </div>
                )}
                {source && review.selected === source.id && ticket && visit && (
                  <ReturnReviewDialog
                    event={event}
                    ticket={ticket}
                    source={source}
                    outside={outside}
                    review={review}
                  />
                )}
              </div>
            );
          })
        }
      </PagedList>
    </div>
  );
};

const ReturnSummary = ({
  event,
  reason,
}: {
  event: ReturnEvent;
  reason?: Reason | null;
}) => {
  const label = returnLabels[event.kind];
  return (
    <>
      {event.excluded ? (
        <Lozenge maxWidth="100%">{label.text} · excluded by you</Lozenge>
      ) : (
        <Lozenge appearance={label.appearance} maxWidth="100%">
          {label.text}
        </Lozenge>
      )}
      <span>
        {event.from} → {event.to}
      </span>
      {reason && <ReasonTag reason={reason} />}
    </>
  );
};

const ReturnReviewDialog = ({
  event,
  ticket,
  source,
  outside,
  review: { save, close },
}: {
  event: ReturnEvent;
  ticket: Ticket;
  source: NonNullable<ReturnEvent["source"]>;
  outside: boolean;
  review: ReturnType<typeof useReturnReview>;
}) => {
  const { sample, editing, refreshing, snapshot } = useDashboard();
  const visit = ticket.visits[source.visitIndex];
  const card = snapshot?.kpi;
  const field =
    event.kind === "Qa" || event.kind === "Review"
      ? returnCounts[event.kind]
      : undefined;
  const canAdjust = !outside && !sample && field !== undefined;
  return (
    <EvidenceDialog
      ticket={ticket}
      index={source.visitIndex}
      close={close}
      summary={<ReturnSummary event={event} reason={visit.reason} />}
      footer={
        <div className="flex w-full flex-col gap-2">
          {save.isError && (
            <p role="alert" className="text-danger">
              {errorMessage(save.error)}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {outside ? (
              <span className="mr-auto text-[13px]">
                Outside this sprint. Excluded from Quality.
              </span>
            ) : (
              canAdjust && (
                <span role="status" className="mr-auto text-[13px]">
                  {event.excluded ? "Excluded from" : "Included in"} this
                  sprint’s automatic{" "}
                  {event.kind === "Qa" ? "QA" : "code review"} count.
                  {card && card.inputs[field] !== card.baseline[field] && (
                    <span className="block">
                      A manual total overrides this count.
                    </span>
                  )}
                </span>
              )
            )}
            <Button
              appearance={canAdjust ? "subtle" : "primary"}
              onClick={close}
              isDisabled={save.isPending}
            >
              Close
            </Button>
            {canAdjust && (
              <Button
                appearance="primary"
                isLoading={save.isPending}
                isDisabled={editing || refreshing || save.isPending}
                onClick={() =>
                  save.mutate({ id: source.id, excluded: !event.excluded })
                }
              >
                {event.excluded ? "Restore to Quality" : "Exclude from Quality"}
              </Button>
            )}
          </div>
        </div>
      }
    />
  );
};
