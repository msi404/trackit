import Button from "@atlaskit/button/default/button";
import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import { EmptyView } from "@/components/EmptyView";
import { DataFlowIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { ticketActivity } from "../activity";
import { DashboardContext, useDashboard } from "../context";
import { Discussion } from "../Discussion";
import { Duration } from "../Duration";
import { StatusBadge, VisitBadge } from "../Status";
import { JiraLink } from "../TicketContext";
import type { Leaf } from "./layout";

const VisitDetails = ({ ticket, index }: { ticket: Ticket; index: number }) => {
  const { activityDate, missingComments } = useDashboard();
  const { groups, sources } = ticketActivity(ticket);
  const group = groups[index];
  const { visit } = group;
  const next = groups[index + 1];
  return (
    <>
      <div className="flex items-center gap-2">
        <VisitBadge ticket={ticket} visit={visit} />
        {!visit.completed && <Duration ms={visit.elapsedMs} />}
        {!next && <span className="text-muted-foreground">Current</span>}
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">
        {activityDate(visit.at)}
        {next && ` → ${activityDate(next.visit.at)}`}
      </p>
      {!visit.reason && !group.comments.length && (
        <EmptyView
          compact
          kind="comments"
          header={
            missingComments.includes(ticket.key)
              ? "Comments unavailable in this snapshot."
              : "No comments during this visit."
          }
        />
      )}
      <Discussion group={group} ticket={ticket} sources={sources} />
    </>
  );
};

export const TreeDetails = ({
  leaf,
  close,
  choose,
}: {
  leaf: Leaf;
  close: () => void;
  choose: (key: string) => void;
}) => {
  const dashboard = useDashboard();
  const { report } = dashboard;
  const item = leaf.kind === "link" ? leaf.item : null;
  return (
    <ModalDialog width="medium" onClose={close} shouldReturnFocus>
      <ModalHeader hasCloseButton closeButtonLabel="Close node details">
        <ModalTitle>
          {leaf.kind === "visit"
            ? `${leaf.ticket.key} · Visit ${leaf.index + 1} of ${leaf.ticket.visits.length}`
            : `${leaf.parentKey} · ${leaf.item.relation} ${leaf.item.key}`}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="pb-5 [overflow-wrap:anywhere]">
          {leaf.kind === "visit" && (
            <DashboardContext
              value={
                leaf.asOf
                  ? {
                      ...dashboard,
                      missingComments: leaf.missingComments
                        ? [leaf.ticket.key]
                        : [],
                    }
                  : dashboard
              }
            >
              {leaf.asOf && (
                <p className="mb-3 text-[13px] text-muted-foreground">
                  Linked work as of {dashboard.activityDate(leaf.asOf)} ·
                  Excluded from totals
                </p>
              )}
              <VisitDetails ticket={leaf.ticket} index={leaf.index} />
            </DashboardContext>
          )}
          {item && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <JiraLink issue={item.key} label={item.key} />
                {item.status ? (
                  <StatusBadge
                    status={item.status}
                    category={item.statusCategory}
                  />
                ) : (
                  "Status unavailable"
                )}
              </div>
              <p className="my-3 text-base font-semibold" dir="auto">
                {item.title}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                <dt className="text-muted-foreground">Type</dt>
                <dd>{item.issueType ?? "Unavailable"}</dd>
                <dt className="text-muted-foreground">Priority</dt>
                <dd>{item.priority ?? "Unavailable"}</dd>
                <dt className="text-muted-foreground">Assignee</dt>
                <dd>{item.assignee ?? "Unavailable"}</dd>
              </dl>
              <div className="mt-5">
                {report.tickets.some((other) => other.key === item.key) ? (
                  <Button
                    iconBefore={DataFlowIcon}
                    onClick={() => {
                      close();
                      choose(item.key);
                    }}
                  >
                    Open Node view for {item.key}
                  </Button>
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    This linked ticket is outside your ticket list. Its time is
                    excluded from your totals.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </ModalBody>
    </ModalDialog>
  );
};
