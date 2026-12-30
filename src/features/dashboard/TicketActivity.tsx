import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import { DropdownItem } from "@atlaskit/dropdown-menu";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import Heading from "@atlaskit/heading";
import SectionMessage from "@atlaskit/section-message";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { EmptyView } from "@/components/EmptyView";
import { LoadingSection } from "@/components/LoadingSection";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { CloseIcon, MoreIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { Discussion } from "./Discussion";
import { Duration } from "./Duration";
import { statusColor } from "./format";
import { LinkedWorkItems } from "./LinkedWorkItems";
import { PageControls } from "./Pagination";
import { VisitBadge } from "./Status";
import { CommentList } from "./TicketContext";
import {
  useActivityDay,
  useActivityEntry,
  type useTicketDetail,
} from "./useTicketDetail";

type Model = ReturnType<typeof useTicketDetail>;
type Props = { ticket: Ticket; model: Model };

const ActivityDay = ({ model }: { model: Model }) => {
  const day = useActivityDay(model.scroll, model.activity);
  return <span className="activity-day">{day || "Activity"}</span>;
};

const ActivityTools = ({ ticket, model }: Props) => {
  const { scroll, jumpToActivity, unavailable } = model;
  return (
    <div className="activity-toolbar">
      <ActivityDay model={model} />
      <span className="activity-rule" aria-hidden />
      <SegmentedTabList>
        <Tab>History</Tab>
        <Tab>
          Comments
          {!unavailable && ` (${model.deferred ?? ticket.comments.length})`}
        </Tab>
        <Tab>Linked work items ({ticket.links.length})</Tab>
      </SegmentedTabList>
      <DropdownMenu<HTMLButtonElement>
        shouldRenderToParent
        placement="bottom-end"
        menuLabel="Jump to"
        trigger={({ triggerRef, ...props }) => (
          <IconButton
            {...props}
            ref={triggerRef}
            label="Jump to ticket section"
            appearance="subtle"
            spacing="compact"
            icon={MoreIcon}
          />
        )}
      >
        <DropdownItem
          onClick={() => {
            if (scroll.current) scroll.current.scrollTop = 0;
          }}
        >
          Ticket description
        </DropdownItem>
        <DropdownItem onClick={jumpToActivity}>Start of activity</DropdownItem>
        <DropdownItem
          onClick={() => {
            if (scroll.current)
              scroll.current.scrollTop = scroll.current.scrollHeight;
          }}
        >
          End of activity
        </DropdownItem>
      </DropdownMenu>
    </div>
  );
};

const Timeline = ({ ticket, model }: Props) => {
  const { status, showHistory, history, activityDate, sources } = model;
  return (
    <div className="w-full min-w-0">
      <div className="mt-5 mb-5 flex items-center gap-3">
        <Heading size="small" as="h2">
          Status history
        </Heading>
        {status && (
          <Button
            spacing="compact"
            iconAfter={CloseIcon}
            aria-label="Show all visits"
            onClick={() => showHistory()}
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
                className="absolute top-1 -left-[7px] size-3 rounded-full ring-4 ring-[var(--ds-surface-overlay)]"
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
                inTicket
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
  );
};

export const TicketActivity = ({
  ticket,
  model,
  checking,
}: Props & { checking?: boolean }) => {
  useActivityEntry(model);
  const {
    activity,
    tab,
    changeTab,
    unavailable,
    thread,
    commentGroups,
    sources,
  } = model;
  return (
    <div ref={activity} className="ticket-stream">
      <Tabs
        id="ticket-activity"
        selected={tab}
        onChange={changeTab}
        shouldUnmountTabPanelOnChange
      >
        <ActivityTools ticket={ticket} model={model} />
        <TabPanel>
          <Timeline ticket={ticket} model={model} />
        </TabPanel>
        <TabPanel>
          <section
            aria-label="All comments"
            className="w-full min-w-0 scroll-mt-16"
            ref={thread.start}
          >
            {model.deferred !== undefined ? (
              checking ? (
                <LoadingSection label="Loading comments" />
              ) : (
                <p className="py-4">
                  Refresh from Jira to load these comments.
                </p>
              )
            ) : (
              !unavailable &&
              !ticket.comments.length && (
                <EmptyView
                  compact
                  kind="comments"
                  header="No visible comments on this ticket."
                />
              )
            )}
            {commentGroups.map(({ visit, index, notes }) => (
              <div key={index} className="mt-5">
                <VisitBadge ticket={ticket} visit={visit} />
                <CommentList
                  inTicket
                  notes={notes}
                  issue={ticket.key}
                  sources={sources}
                />
              </div>
            ))}
            {model.deferred === undefined && (
              <PageControls
                {...thread.controls}
                noun="comment"
                label="All comments"
              />
            )}
          </section>
        </TabPanel>
        <TabPanel>
          <div className="mt-3 w-full min-w-0">
            <LinkedWorkItems ticket={ticket} />
          </div>
        </TabPanel>
      </Tabs>
      {unavailable && tab !== 2 && (
        <div role="status" className="mt-3">
          <SectionMessage appearance="warning">
            Comments unavailable in this snapshot. Refresh from Jira to try
            again.
          </SectionMessage>
        </div>
      )}
    </div>
  );
};
