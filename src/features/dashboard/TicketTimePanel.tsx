import Heading from "@atlaskit/heading";
import { MetricText } from "@atlaskit/primitives/compiled";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import type { Ticket } from "@/types/workspace";
import { Duration } from "./Duration";
import { TimeBreakdown } from "./Status";
import type { useTicketDetail } from "./useTicketDetail";

export const TicketTimePanel = ({
  ticket,
  model,
}: {
  ticket: Ticket;
  model: ReturnType<typeof useTicketDetail>;
}) => (
  <div className="panel p-4" ref={model.timePanel}>
    <Heading size="small" as="h2">
      Time in status
    </Heading>
    <div className="mt-2">
      <Tabs
        id="ticket-time"
        selected={model.timeIndex}
        onChange={model.changeTime}
        shouldUnmountTabPanelOnChange
      >
        <SegmentedTabList>
          <Tab>Lead time</Tab>
          <Tab>Cycle time</Tab>
        </SegmentedTabList>
        {([ticket.leadTime, ticket.cycleTime] as const).map((period, index) => (
          <TabPanel key={index === 0 ? "lead" : "cycle"}>
            {period ? (
              <div className="w-full min-w-0">
                <div className="mt-3 flex flex-wrap items-baseline gap-x-2">
                  <MetricText size="medium">
                    <Duration ms={period.totalMs} />
                  </MetricText>
                  <span className="text-xs text-muted-foreground">
                    {ticket.visits[period.endIndex] ? "Completed" : "Ongoing"}
                  </span>
                </div>
                <p className="mt-1 mb-3 text-xs text-muted-foreground">
                  {index === 0
                    ? "From creation"
                    : `From first active status · ${ticket.visits[period.startIndex].status}`}
                </p>
                <TimeBreakdown
                  totals={period.totals}
                  totalMs={period.totalMs}
                  selected={model.status}
                  select={model.showTimedVisits}
                  detail
                />
              </div>
            ) : (
              <p className="mt-3 text-[13px] text-muted-foreground">
                Cycle time is unavailable. No active status was recorded.
              </p>
            )}
          </TabPanel>
        ))}
      </Tabs>
    </div>
  </div>
);
