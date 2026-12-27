import { InsightsIcon, RefreshIcon } from "@/lib/icons";
import { lazy, Suspense, useCallback, useState } from "react";
import { Outlet, useMatches, useNavigate } from "@tanstack/react-router";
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
import { useJiraRead } from "@/features/onboarding/useAutoRefresh";
import { errorMessage } from "@/services/workspace";
import type { Snapshot, Ticket } from "@/types/workspace";
import { usePreference } from "@/lib/usePreference";
import { activityDateLabel, dateLabel } from "./format";
import { TimeProvider, TimeUnitPicker } from "./Duration";
import { DashboardContext, type TicketTab } from "./context";
import { Header, Sidebar, modes, pages } from "./Navigation";

const TicketDetail = lazy(() => import("./TicketDetail"));
const SprintInsights = lazy(() => import("./SprintInsights"));
const JiraSettings = lazy(() => import("@/features/onboarding/JiraSettings"));

function ReportView({
  snapshot,
  sample,
  controller,
  status,
  filter,
  empty,
}: {
  empty: boolean;
  snapshot: Snapshot;
  sample: boolean;
  controller: WorkspaceController;
  status: string;
  filter: (next: string) => void;
}) {
  const [selected, select] = useState<{
    key: string;
    tab: TicketTab;
  } | null>(null);
  const open = useCallback(
    (ticket: Ticket, tab: TicketTab = "history") =>
      select({ key: ticket.key, tab }),
    [],
  );
  const { report, missingComments, minutePrecision } = snapshot;
  const ticket = selected
    ? report.tickets.find((t) => t.key === selected.key)
    : undefined;
  if (selected && !ticket) select(null);
  const detail = useJiraRead(
    controller.refresh.enabled && ticket ? snapshot : undefined,
    { ticket: ticket?.key ?? "" },
  );
  const navigate = useNavigate();
  const activityDate = minutePrecision ? dateLabel : activityDateLabel;
  return (
    <DashboardContext
      value={{
        snapshot,
        editing: controller.editing,
        setEditing: controller.setEditing,
        refreshing: !!controller.activity || controller.refresh.checking,
        automatic: controller.refresh.enabled,
        report,
        open,
        sample,
        activityDate,
        missingComments,
        status,
        filter,
      }}
    >
      {empty ? (
        <EmptyState
          header={
            snapshot.excluded.length
              ? "No complete histories available."
              : "No tickets are currently assigned to you in this scope."
          }
        />
      ) : (
        <Outlet />
      )}
      {controller.insightsOpen && snapshot.scope.sprint && (
        <Suspense fallback={<span role="status">Loading insights…</span>}>
          <SprintInsights controller={controller} />
        </Suspense>
      )}
      {selected && ticket && (
        <Suspense fallback={<span role="status">Loading history…</span>}>
          <TicketDetail
            ticket={ticket}
            checking={detail.isFetching}
            refreshError={detail.error}
            initialTab={selected.tab}
            viewTree={() => {
              select(null);
              void navigate({
                to: "/tree",
                search: { ticket: ticket.key },
              });
            }}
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
            {data.connected && c.refresh.automatic && (
              <span>
                {" "}
                ·{" "}
                {c.refresh.offline
                  ? "Offline"
                  : c.refresh.checking
                    ? "Checking Jira…"
                    : "Auto-refresh on"}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {current.scope.sprint && (
            <Button
              iconBefore={InsightsIcon}
              onClick={() => c.setInsightsOpen(true)}
            >
              Sprint insights
            </Button>
          )}
          {path !== "/kpi" && <TimeUnitPicker />}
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
      {!c.step && (c.activity || c.error || c.refresh.error) && (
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
      <ReportView
        empty={report.tickets.length === 0 && path !== "/kpi"}
        key={path}
        controller={c}
        snapshot={current}
        sample={data.sample}
        status={status}
        filter={filter}
      />
    </>
  );
}

export function Workspace() {
  // While a lazy route loads, keep the current Outlet inside its own provider.
  const path = useMatches({
    select: (matches) => matches.at(-1)?.pathname ?? "/",
  });
  const about = path === "/about";
  const c = useWorkspace(path);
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
                  key={JSON.stringify([
                    data.site,
                    current.scope.project.id,
                    current.scope.sprint?.id,
                  ])}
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
