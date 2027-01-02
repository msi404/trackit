import { AppProvider } from "@atlaskit/app-provider/app-provider";
import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import {
  Navigate,
  Outlet,
  useMatches,
  useSearch,
} from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { LoadingSection } from "@/components/LoadingSection";
import { Feedback } from "@/features/onboarding/Feedback";
import { RefreshStatus } from "@/features/onboarding/RefreshStatus";
import {
  useWorkspace,
  type WorkspaceController,
} from "@/features/onboarding/useWorkspace";
import { RefreshIcon } from "@/lib/icons";
import { usePreference } from "@/lib/usePreference";
import { errorMessage } from "@/services/workspace";
import type { Snapshot } from "@/types/workspace";
import { DashboardContext } from "./context";
import { TimeProvider, TimeUnitPicker } from "./Duration";
import { dateLabel } from "./format";
import { Header, modes, pages, Sidebar } from "./Navigation";
import { NoTickets } from "./NoTickets";
import { useReportView } from "./useReportView";

const TicketDetail = lazy(() => import("./TicketDetail"));
const JiraSettings = lazy(() => import("@/features/onboarding/JiraSettings"));

const ReportView = ({
  path,
  snapshot,
  sample,
  controller,
  status,
  filter,
  empty,
}: {
  path: string;
  empty: boolean;
  snapshot: Snapshot;
  sample: boolean;
  controller: WorkspaceController;
  status: string;
  filter: (next: string) => void;
}) => {
  const {
    selected,
    close,
    open,
    report,
    missingComments,
    ticket,
    detail,
    viewTree,
    activityDate,
  } = useReportView(snapshot, controller);
  const chooseScope =
    !sample && controller.data?.connected && !controller.activity
      ? () => controller.show("choose")
      : undefined;
  return (
    <DashboardContext
      value={{
        snapshot,
        snapshots: controller.data?.snapshots,
        chooseScope,
        editing: controller.editing,
        setEditing: controller.setEditing,
        refreshing: !!controller.activity || controller.refresh.checking,
        loadingSection: controller.refresh.checking
          ? controller.refresh.section
          : undefined,
        automatic: controller.refresh.enabled,
        localAi: controller.localAi.enabled,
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
        <NoTickets />
      ) : controller.refresh.checking &&
        ((path === "/worklog" && !snapshot.worklogs) ||
          (path === "/kpi" &&
            snapshot.scope.sprint &&
            !snapshot.kpi?.observed &&
            !snapshot.kpi?.edited)) ? (
        <LoadingSection label="Loading report data" />
      ) : (
        <Outlet />
      )}
      {selected && ticket && (
        <Suspense fallback={<span role="status">Loading history…</span>}>
          <TicketDetail
            ticket={ticket}
            checking={detail.isFetching}
            refreshError={detail.error}
            initialTab={selected.tab}
            viewTree={viewTree}
            close={close}
          />
        </Suspense>
      )}
    </DashboardContext>
  );
};

const WorkspaceLayout = ({
  controller: c,
  expanded,
  path,
}: {
  controller: WorkspaceController;
  expanded: boolean;
  path: string;
}) => {
  const [overviewStatus, filterOverview] = useState("");
  const [listStatus, filterList] = useState("");
  const { current, data } = c;
  if (!current || !data) return null;

  return (
    <div className="workspace" data-expanded={expanded}>
      <Sidebar
        path={path}
        localAi={c.localAi.enabled}
        report={current.report}
        expanded={expanded}
        status={listStatus}
        filter={filterList}
      />
      <main className="report min-w-0">
        {path === "/stories" && !c.localAi.enabled ? (
          c.localAi.loading ? (
            <LoadingSection label="Loading settings" />
          ) : (
            <Navigate to="/" replace />
          )
        ) : path === "/about" ? (
          <Outlet />
        ) : (
          <WorkspaceReport
            controller={c}
            path={path}
            status={path === "/tickets" ? listStatus : overviewStatus}
            filter={path === "/tickets" ? filterList : filterOverview}
          />
        )}
      </main>
    </div>
  );
};

const WorkspaceReport = ({
  controller: c,
  path,
  status,
  filter,
}: {
  controller: WorkspaceController;
  path: string;
  status: string;
  filter: (value: string) => void;
}) => {
  const { current, data } = c;
  if (!current || !data) return null;
  const title =
    path === "/" || path === "/tickets"
      ? "My tickets"
      : pages.find((p) => p.to === path)?.title;
  const { report, excluded, missingComments } = current;
  return (
    <>
      {path !== "/stories" && (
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
                  · <RefreshStatus refresh={c.refresh} />
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!["/kpi", "/worklog"].includes(path) && <TimeUnitPicker />}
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
      )}
      {!c.step && (c.activity || c.error || c.refresh.error) && (
        <div className="mb-4">
          <Feedback controller={c} />
        </div>
      )}
      {path !== "/stories" && current.minutePrecision && (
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
      {path !== "/worklog" &&
        path !== "/stories" &&
        (excluded.length > 0 || missingComments.length > 0) && (
          <div className="mb-4" role="status">
            <SectionMessage appearance="warning">
              {excluded.length > 0 && (
                <p>
                  Excluded from totals for status and Pending due to incomplete
                  history · {excluded.join(", ")}
                </p>
              )}
              {missingComments.length > 0 && (
                <p>Comments unavailable · {missingComments.join(", ")}</p>
              )}
            </SectionMessage>
          </div>
        )}
      <ReportView
        path={path}
        empty={
          report.tickets.length === 0 &&
          !["/", "/kpi", "/worklog", "/stories"].includes(path)
        }
        key={JSON.stringify([path, c.connectionRevision])}
        controller={c}
        snapshot={current}
        sample={data.sample}
        status={status}
        filter={filter}
      />
    </>
  );
};

export const Workspace = () => {
  // While a lazy route loads, keep the current Outlet inside its own provider.
  const path = useMatches({
    select: (matches) => matches.at(-1)?.pathname ?? "/",
  });
  const about = path === "/about";
  const { report: selectedReport } = useSearch({ strict: false });
  const c = useWorkspace(path, selectedReport);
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
                <WorkspaceLayout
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
              {(c.step || (!data.sample && !current)) && (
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
};
