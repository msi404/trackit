import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import Button from "@atlaskit/button/default/button";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import Heading from "@atlaskit/heading";
import SectionMessage from "@atlaskit/section-message";
import { MetricText } from "@atlaskit/primitives/compiled";
import { useMemo, useState } from "react";
import { errorMessage } from "@/services/workspace";
import { CloseIcon, DataFlowIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { statusColor } from "./format";
import { currentVisit, ticketActivity } from "./activity";
import { Duration } from "./Duration";
import { useDashboard, type TicketTab } from "./context";
import { StatusBadge, TimeBreakdown } from "./Status";
import { Discussion } from "./Discussion";
import { PageControls, usePage } from "./Pagination";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { CommentList, JiraLink } from "./TicketContext";
import { LinkedWorkItems } from "./LinkedWorkItems";

export default function TicketDetail({
  ticket,
  checking,
  refreshError,
  initialTab = "history",
  viewTree,
  close,
}: {
  ticket: Ticket;
  checking?: boolean;
  refreshError?: unknown;
  initialTab?: TicketTab;
  viewTree?: () => void;
  close: () => void;
}) {
  const [status, select] = useState<string>();
  const { sample, activityDate, missingComments } = useDashboard();
  const unavailable = missingComments.includes(ticket.key);
  const { groups, sources } = useMemo(() => ticketActivity(ticket), [ticket]);
  const history = status
    ? groups.filter((g) => g.visit.status === status)
    : groups;
  const thread = usePage(ticket.comments);
  const pageNotes = new Set(thread.items);

  const [tab, changeTab] = useState(
    { history: 0, comments: 1, links: 2 }[initialTab],
  );
  return (
    <ModalDialog
      width="min(1110px, calc(100vw - 80px))"
      height="min(890px, calc(100dvh - 104px))"
      onClose={close}
      shouldReturnFocus
    >
      <ModalHeader hasCloseButton closeButtonLabel="Close ticket">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-3 font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <IssueTypeIcon item={ticket} />
              <JiraLink issue={ticket.key} label={ticket.key} />
            </span>
            <StatusBadge status={currentVisit(ticket).status} />
            {checking && <span role="status">Checking Jira…</span>}
            {viewTree && (
              <Button
                appearance="subtle"
                spacing="compact"
                iconBefore={DataFlowIcon}
                onClick={viewTree}
              >
                Node view
              </Button>
            )}
          </div>
          <div
            dir="auto"
            className="max-h-[15dvh] overflow-auto [overflow-wrap:anywhere]"
          >
            <ModalTitle>{ticket.title}</ModalTitle>
          </div>
        </div>
      </ModalHeader>
      <ModalBody>
        {!!refreshError && (
          <SectionMessage
            appearance="warning"
            title="Showing saved ticket details"
          >
            {errorMessage(refreshError)}
          </SectionMessage>
        )}
        <div className={tab === 2 ? undefined : "ticket-layout"}>
          <div className="ticket-activity">
            {unavailable && tab !== 2 && (
              <div role="status" className="mb-3">
                <SectionMessage appearance="warning">
                  Comments unavailable in this snapshot. Refresh from Jira to
                  try again.
                </SectionMessage>
              </div>
            )}
            <Tabs
              id="ticket-activity"
              selected={tab}
              onChange={changeTab}
              shouldUnmountTabPanelOnChange
            >
              <SegmentedTabList>
                <Tab>History</Tab>
                <Tab>
                  Comments{!unavailable && " (" + ticket.comments.length + ")"}
                </Tab>
                <Tab>Linked work items ({ticket.links.length})</Tab>
              </SegmentedTabList>
              <TabPanel>
                <div className="w-full">
                  <div className="mt-5 mb-5 flex items-center gap-3">
                    <Heading size="small" as="h2">
                      Status history
                    </Heading>
                    {status && (
                      <Button
                        spacing="compact"
                        iconAfter={CloseIcon}
                        aria-label="Show all visits"
                        onClick={() => select(undefined)}
                      >
                        {status}
                      </Button>
                    )}
                  </div>
                  <ol className="ml-1.5" aria-label="Status history">
                    {history.map((group) => {
                      const { visit } = group;
                      return (
                        <li
                          className="relative border-l-2 pb-6 pl-5 last:border-transparent"
                          key={group.index}
                        >
                          <span
                            className="absolute top-1 -left-[7px] size-3 rounded-full ring-4 ring-background"
                            style={{ background: statusColor(visit.status) }}
                          />
                          <div className="flex items-center justify-between gap-4 text-sm font-semibold">
                            {visit.status}
                            {!visit.completed && (
                              <span>
                                {visit.ongoing && (
                                  <span className="font-normal text-muted-foreground">
                                    Current ·{" "}
                                  </span>
                                )}
                                <Duration ms={visit.elapsedMs} />
                              </span>
                            )}
                          </div>
                          <time
                            className="mt-1 text-xs text-muted-foreground"
                            dateTime={visit.at}
                          >
                            {activityDate(visit.at)}
                          </time>
                          <Discussion
                            group={group}
                            ticket={ticket}
                            sources={sources}
                            fullHistory={!status}
                          />
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </TabPanel>
              <TabPanel>
                <section
                  aria-label="All comments"
                  className="w-full scroll-mt-16"
                  ref={thread.start}
                >
                  {!unavailable && !ticket.comments.length && (
                    <p className="my-5 text-muted-foreground">
                      No visible comments on this ticket.
                    </p>
                  )}
                  {groups.map(({ visit, comments, index }) => {
                    const notes = comments.filter((note) => pageNotes.has(note));
                    if (!notes.length) return null;
                    return (
                      <div key={index} className="mt-5">
                        <StatusBadge status={visit.status} />
                        <CommentList
                          notes={notes}
                          issue={ticket.key}
                          sources={sources}
                        />
                      </div>
                    );
                  })}
                  <PageControls
                    {...thread.controls}
                    noun="comment"
                    label="All comments"
                  />
                </section>
              </TabPanel>
              <TabPanel>
                <div className="mt-4 w-full min-w-0">
                  <LinkedWorkItems ticket={ticket} />
                </div>
              </TabPanel>
            </Tabs>
          </div>
          <aside
            aria-label="Ticket details"
            className="ticket-info"
            hidden={tab === 2}
          >
            <div className="panel p-4">
              <Heading size="small" as="h2">
                Time in status
              </Heading>
              <div className="my-3 flex items-baseline gap-2">
                <MetricText size="medium">
                  <Duration ms={ticket.totalMs} />
                </MetricText>
                <span className="text-xs text-muted-foreground">
                  total · {sample ? "Sample" : "Jira"} history
                </span>
              </div>
              <TimeBreakdown
                totals={ticket.totals}
                totalMs={ticket.totalMs}
                selected={status}
                select={(next) => {
                  select(next);
                  changeTab(0);
                }}
                detail
              />
            </div>
          </aside>
        </div>
      </ModalBody>
    </ModalDialog>
  );
}
