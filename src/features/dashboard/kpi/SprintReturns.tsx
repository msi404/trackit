import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { EmptyView } from "@/components/EmptyView";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import type { SprintEvidence } from "@/types/kpi";
import { useDashboard } from "../context";
import { PagedList } from "../Pagination";

type ReturnEvent = NonNullable<SprintEvidence["returns"]>[number];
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
  const { report, activityDate } = useDashboard();
  const { start, through, returns, outside } = evidence;
  if (!returns) return null;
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
        <ReturnList events={returns} />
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
                <ReturnList events={events} outside={id !== "during"} />
              </TabPanel>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  );
};

const ReturnList = ({
  events,
  outside = false,
}: {
  events: ReturnEvent[];
  outside?: boolean;
}) => {
  const { report, open, activityDate } = useDashboard();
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
      ) : null}
      <PagedList items={events} label="Sprint returns" noun="return">
        {(page, offset) =>
          page.map((event, index) => {
            const ticket = tickets.get(event.key);
            const label = returnLabels[event.kind];
            return (
              <div
                // Simultaneous visits can have identical transition data. Keep their source order.
                key={[
                  event.key,
                  event.at,
                  event.from,
                  event.to,
                  offset + index,
                ].join("/")}
                className="flex flex-wrap items-center gap-3 border-b py-2"
              >
                {ticket ? (
                  <Button spacing="compact" onClick={() => open(ticket)}>
                    {event.key}
                  </Button>
                ) : (
                  event.key
                )}
                <Lozenge appearance={label.appearance}>{label.text}</Lozenge>
                <span>
                  {event.from} → {event.to}
                </span>
                <time
                  dateTime={event.at}
                  className="ml-auto text-muted-foreground"
                >
                  {activityDate(event.at)}
                </time>
              </div>
            );
          })
        }
      </PagedList>
    </div>
  );
};
