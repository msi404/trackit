import { RefreshIcon } from "@/lib/icons";
import { lazy, Suspense, useCallback, useState } from "react";
import { Outlet, useMatches } from "@tanstack/react-router";
import { AppProvider } from "@atlaskit/app-provider/app-provider";
import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import EmptyState from "@atlaskit/empty-state";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import {
  useWorkspace,
  type WorkspaceController,
} from "@/features/onboarding/useWorkspace";
import { Feedback } from "@/features/onboarding/Feedback";
import { errorMessage } from "@/services/workspace";
import type { Snapshot, Ticket } from "@/types/workspace";
import { usePreference } from "@/lib/usePreference";
import { activityDateLabel, dateLabel } from "./format";
import { TimeProvider, TimeUnitPicker } from "./Duration";
import { DashboardContext, type TicketTab } from "./context";
import { Header, Sidebar, modes, pages } from "./Navigation";

const TicketDetail = lazy(() => import("./TicketDetail"));
const JiraSettings = lazy(() => import("@/features/onboarding/JiraSettings"));

function ReportView({
  snapshot,
  sample,
  status,
  filter,
}: {
  snapshot: Snapshot;
  sample: boolean;
  status: string;
  filter: (next: string) => void;
}) {
  const [selected, select] = useState<{
    ticket: Ticket;
    tab: TicketTab;
  } | null>(null);
  const open = useCallback(
    (ticket: Ticket, tab: TicketTab = "history") => select({ ticket, tab }),
    [],
  );
  const { report, missingComments, minutePrecision } = snapshot;
  const activityDate = minutePrecision ? dateLabel : activityDateLabel;
  return (
    <DashboardContext
      value={{
        report,
        open,
        sample,
        activityDate,
        missingComments,
        status,
        filter,
      }}
    >
      <Outlet />
      {selected && (
        <Suspense fallback={<span role="status">Loading history…</span>}>
          <TicketDetail
            ticket={selected.ticket}
            initialTab={selected.tab}
            close={() => select(null)}
          />
        </Suspense>
      )}
    </DashboardContext>
  );
}

function Dashboard({
  controller: c,
  expanded,
  path,
}: {
  controller: WorkspaceController;
  expanded: boolean;
  path: string;
}) {
  const [status, filter] = useState("");
  const { current, data } = c;
  if (!current || !data) return null;

  return (
    <div className="workspace" data-expanded={expanded}>
      <Sidebar
        path={path}
        report={current.report}
        expanded={expanded}
        status={status}
        filter={filter}
      />
      <main className="report min-w-0">
        {path === "/about" ? (
          <Outlet />
        ) : (
          <DashboardReport
            controller={c}
            path={path}
            status={status}
            filter={filter}
          />
        )}
      </main>
    </div>
  );
}

function DashboardReport({
  controller: c,
  path,
  status,
  filter,
}: {
  controller: WorkspaceController;
  path: string;
  status: string;
  filter: (value: string) => void;
}) {
  const { current, data } = c;
  if (!current || !data) return null;
  const title =
    path === "/" ? "My tickets" : pages.find((p) => p.to === path)?.title;
  const { report, excluded, missingComments } = current;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Heading size="xlarge" as="h1">
            {title}
          </Heading>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {data.sample ? "Snapshot from" : "Jira snapshot ·"}{" "}
            {dateLabel(report.asOf)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <TimeUnitPicker />
          {!data.sample && (
            <Button
              appearance="primary"
              iconBefore={RefreshIcon}
              isDisabled={!!c.activity}
              onClick={() =>
                data.connected ? c.sync(current.scope) : c.show("connect")
              }
            >
              Refresh from Jira
            </Button>
          )}
        </div>
      </div>
      {!c.step && (c.activity || c.error) && (
        <div className="mb-4">
          <Feedback controller={c} />
        </div>
      )}
      {current.minutePrecision && (
        <div role="status" className="mb-4">
          <SectionMessage>
            Imported from Jira. Times are approximate to the minute.{" "}
            {!data.connected && (
              <Button
                appearance="subtle"
                spacing="compact"
                onClick={() => c.show("connect")}
              >
                Connect to refresh this sprint
              </Button>
            )}
          </SectionMessage>
        </div>
      )}
      {(excluded.length > 0 || missingComments.length > 0) && (
        <div className="mb-4" role="status">
          <SectionMessage appearance="warning">
            {excluded.length > 0 && (
              <p>
                Excluded from totals due to incomplete history ·{" "}
                {excluded.join(", ")}
              </p>
            )}
            {missingComments.length > 0 && (
              <p>Comments unavailable · {missingComments.join(", ")}</p>
            )}
          </SectionMessage>
        </div>
      )}
      {report.tickets.length === 0 ? (
        <EmptyState
          header={
            excluded.length
              ? "No complete histories available."
              : "No tickets are currently assigned to you in this scope."
          }
        />
      ) : (
        <ReportView
          key={path}
          snapshot={current}
          sample={data.sample}
          status={status}
          filter={filter}
        />
      )}
    </>
  );
}

export function Workspace() {
  const c = useWorkspace();
  // While a lazy route loads, keep the current Outlet inside its own provider.
  const path = useMatches({
    select: (matches) => matches.at(-1)?.pathname ?? "/",
  });
  const about = path === "/about";
  const { query, data, current } = c;
  const [mode, choose] = usePreference("trackit.appearance", modes, "auto");
  const [layout, setLayout] = usePreference(
    "trackit.sidebar",
    ["expanded", "collapsed"] as const,
    window.innerWidth < 1060 ? "collapsed" : "expanded",
  );
  const expanded = layout === "expanded";
  return (
    <AppProvider defaultColorMode={mode}>
      <TimeProvider>
        <Header
          about={about}
          controller={c}
          mode={mode}
          choose={choose}
          expanded={expanded}
          toggle={() => setLayout(expanded ? "collapsed" : "expanded")}
        />
        {about && !current && (
          <main className="report">
            <Outlet />
          </main>
        )}
        <div hidden={about && !current}>
          {query.isError ? (
            <main className="mx-auto mt-10 max-w-xl" role="alert">
              <SectionMessage
                appearance="error"
                title="Couldn’t load your workspace"
              >
                <p className="mb-2">{errorMessage(query.error)}</p>
                <Button
                  iconBefore={RefreshIcon}
                  onClick={() => query.refetch()}
                >
                  Try again
                </Button>
              </SectionMessage>
            </main>
          ) : !data ? (
            <main
              className="flex justify-center items-center gap-3 p-10"
              role="status"
            >
              <Spinner size="medium" /> Loading tickets…
            </main>
          ) : (
            <>
              {current && (
                <Dashboard
                  path={path}
                  key={c.selected + ":" + current.report.asOf}
                  controller={c}
                  expanded={expanded}
                />
              )}
              {!data.sample && (c.step || !current) && (
                <Suspense
                  fallback={
                    <p role="status" className="p-5 text-muted-foreground">
                      Loading connection settings…
                    </p>
                  }
                >
                  <JiraSettings controller={c} />
                </Suspense>
              )}
            </>
          )}
        </div>
      </TimeProvider>
    </AppProvider>
  );
}
