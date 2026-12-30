import IconButton from "@atlaskit/button/icon/button";
import Heading from "@atlaskit/heading";
import ModalDialog, { CloseButton } from "@atlaskit/modal-dialog";
import { FullScreenModalDialog } from "@atlaskit/modal-dialog/full-screen";
import Tooltip from "@atlaskit/tooltip";
import { useState } from "react";
import { LoadingSection } from "@/components/LoadingSection";
import { SyncNotice } from "@/features/onboarding/RefreshStatus";
import { Attachments, TicketDescription } from "./TicketDescription";
import "./ticket.css";
import { MetricText } from "@atlaskit/primitives/compiled";
import SectionMessage from "@atlaskit/section-message";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DataFlowIcon,
  ExitIcon,
  FitIcon,
} from "@/lib/icons";
import { errorMessage } from "@/services/workspace";
import type { Ticket } from "@/types/workspace";
import type { TicketTab } from "./context";
import { Duration } from "./Duration";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { TimeBreakdown } from "./Status";
import { TicketActivity } from "./TicketActivity";
import { JiraLink } from "./TicketContext";
import { TicketFields } from "./TicketFields";
import { TicketStatusBar } from "./TicketStatusBar";
import { useTicketDetail } from "./useTicketDetail";

const TicketDetail = ({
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
}) => {
  const model = useTicketDetail(ticket, initialTab);
  const { details, sprintName, status, sample, expanded, expand } = model;
  const [collapsed, collapse] = useState(false);
  const Dialog = expanded ? FullScreenModalDialog : ModalDialog;
  const parent = details?.parent;
  return (
    <Dialog
      width="min(1280px, calc(100vw - 80px))"
      height="calc(100dvh - 120px)"
      label={ticket.title}
      onClose={close}
      shouldReturnFocus
    >
      <div className="ticket-window">
        <header className="ticket-crumbs">
          <CloseButton label="Close ticket" onClick={close} />
          <IconButton
            appearance="subtle"
            icon={expanded ? ExitIcon : FitIcon}
            label={expanded ? "Restore ticket window" : "Expand ticket window"}
            onClick={() => expand(!expanded)}
          />
          <div className="mr-auto flex min-w-0 items-center gap-2">
            {parent && (
              <>
                <IssueTypeIcon item={{ issueType: parent.kind ?? undefined }} />
                <JiraLink issue={parent.key} label={parent.key} compact />
                <span aria-hidden>/</span>
              </>
            )}
            <IssueTypeIcon item={ticket} />
            <JiraLink issue={ticket.key} label={ticket.key} compact />
            <SyncNotice active={!!checking} />
          </div>
        </header>
        <div className="ticket-layout" data-collapsed={collapsed}>
          <div className="ticket-activity">
            <div className="ticket-title">
              <div dir="auto" className="min-w-0 flex-1">
                <Heading as="h1" size="medium">
                  {ticket.title}
                </Heading>
              </div>
              {viewTree && (
                <Tooltip content="Node view" tag="span">
                  <IconButton
                    appearance="default"
                    label="Node view"
                    icon={DataFlowIcon}
                    onClick={viewTree}
                  />
                </Tooltip>
              )}
            </div>
            <div className="ticket-scroll" ref={model.scroll}>
              <div ref={model.intro}>
                {!!refreshError && (
                  <SectionMessage
                    appearance="warning"
                    title="Showing saved ticket details"
                  >
                    {errorMessage(refreshError)}
                  </SectionMessage>
                )}
                {!details && checking && (
                  <LoadingSection label="Loading description" />
                )}
                {details && (
                  <>
                    <TicketDescription key={ticket.key} details={details} />
                    {!!details.attachments?.length && (
                      <Attachments
                        issue={ticket.key}
                        files={details.attachments}
                      />
                    )}
                  </>
                )}
              </div>
              <TicketActivity
                ticket={ticket}
                model={model}
                checking={checking}
              />
            </div>
          </div>
          <div className="ticket-divider">
            <span>
              <IconButton
                appearance="subtle"
                shape="circle"
                spacing="compact"
                label={
                  collapsed ? "Show ticket details" : "Hide ticket details"
                }
                icon={collapsed ? ChevronLeftIcon : ChevronRightIcon}
                onClick={() => collapse(!collapsed)}
              />
            </span>
          </div>
          <aside
            aria-label="Ticket details"
            className="ticket-side"
            hidden={collapsed}
          >
            <TicketStatusBar
              ticket={ticket}
              showHistory={model.showHistory}
              jumpTo={model.jumpToDetails}
            />
            <div className="ticket-info" ref={model.detailsScroll}>
              {details ? (
                <TicketFields
                  issue={ticket.key}
                  details={details}
                  sprintName={sprintName}
                />
              ) : checking ? (
                <LoadingSection label="Loading ticket details" />
              ) : (
                !sample && (
                  <p className="text-xs text-muted-foreground">
                    Refresh from Jira to load additional ticket details.
                  </p>
                )
              )}
              <div className="panel p-4" ref={model.timePanel}>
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
                  select={model.showHistory}
                  detail
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </Dialog>
  );
};

export default TicketDetail;
