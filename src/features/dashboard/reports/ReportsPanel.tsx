import {
  ButtonMenuItem,
  COLLAPSE_ELEM_BEFORE,
} from "@atlaskit/side-nav-items/button-menu-item";
import { MenuList } from "@atlaskit/side-nav-items/menu-list";
import {
  MenuSection,
  MenuSectionHeading,
} from "@atlaskit/side-nav-items/menu-section";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { RechartsThemeProvider } from "recharts";
import { EmptyView } from "@/components/EmptyView";
import { LoadingSection } from "@/components/LoadingSection";
import { InsightsIcon } from "@/lib/icons";
import type { Reports } from "@/types/reports";
import type { Snapshot } from "@/types/workspace";
import { ChartHeading } from "../ChartHeading";
import { useDashboard } from "../context";
import { DisplayMenu } from "../DisplayMenu";
import { dateLabel } from "../format";
import SprintInsights from "../SprintInsights";
import { AgingReport } from "./AgingReport";
import { ControlChart, HistoryChart, VelocityChart } from "./Charts";
import { chartTheme } from "./chartTheme";
import { groups, type Name, options } from "./menu";
import { ScopeChart } from "./ScopeChart";
import { WorkloadReport } from "./WorkloadReport";
import "../insights.css";
import "./reports.css";

const ReportBody = ({
  name,
  snapshot,
  data,
}: {
  name: Exclude<Name, "Sprint report">;
  snapshot: Snapshot;
  data: Reports;
}) => {
  const { open } = useDashboard();
  if (name === "Scope chart") {
    return <ScopeChart data={data.scopeChart} snapshot={snapshot} />;
  }
  if (
    data.series.at(-1)?.scope === 0 &&
    name !== "Velocity chart" &&
    name !== "Workload report"
  ) {
    return (
      <EmptyView
        kind="tickets"
        header="No tickets at the reporting cutoff"
        description="Choose another sprint or check the ticket creation dates."
      />
    );
  }
  switch (name) {
    case "Velocity chart":
      return <VelocityChart snapshot={snapshot} />;
    case "Control chart":
      return (
        <ControlChart data={data} items={snapshot.report.tickets} open={open} />
      );
    case "Workload report":
      return <WorkloadReport snapshot={snapshot} />;
    case "Aging WIP report":
      return <AgingReport data={data} />;
    default:
      return <HistoryChart data={data} name={name} />;
  }
};

const ReportsPanel = () => {
  const { report: name = "Burndown chart" } = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const select = (report: Name) => {
    void navigate({
      to: "/",
      search: { report },
      resetScroll: false,
      replace: true,
    });
  };
  const { snapshot, loadingSection } = useDashboard();
  const data = snapshot?.reports;
  const sprint = name === "Sprint report";
  const unavailable = (
    <EmptyView
      kind="reports"
      header="Reports unavailable"
      description="Refresh this selection from Jira to load reports."
    />
  );
  const personal =
    !sprint && name !== "Workload report" && name !== "Velocity chart";
  return (
    <div className="overview-reports w-full min-w-0 pt-4 text-[13px]">
      <nav aria-label="Available reports" className="panel p-2">
        {groups.map((group) => (
          <MenuSection key={group.title}>
            <MenuSectionHeading>{group.title}</MenuSectionHeading>
            <MenuList>
              {group.entries.map((entry) => (
                <ButtonMenuItem
                  key={entry}
                  isSelected={entry === name}
                  onClick={() => select(entry)}
                  type="location"
                  elemBefore={COLLAPSE_ELEM_BEFORE}
                >
                  {entry}
                </ButtonMenuItem>
              ))}
            </MenuList>
          </MenuSection>
        ))}
      </nav>
      <div className="report-picker">
        <DisplayMenu<Name>
          label="Choose report"
          icon={InsightsIcon}
          value={name}
          options={options}
          onChange={select}
        />
      </div>
      <section
        className="panel summary-card gap-3"
        aria-labelledby="report-heading"
      >
        <div id="report-heading" aria-live="polite">
          <ChartHeading>{name}</ChartHeading>
        </div>
        {personal && snapshot && data && (
          <p className="text-xs text-muted-foreground">
            Your tickets · {snapshot.report.name} · Through{" "}
            {dateLabel(data.through)}
            {name !== "Scope chart" &&
              snapshot.scope.sprint &&
              !data.datedSprint &&
              " · Sprint dates unavailable. Showing full histories at snapshot time."}
            {snapshot.excluded.length > 0 && " · Partial history coverage"}
          </p>
        )}
        <RechartsThemeProvider value={chartTheme}>
          {(name === "Workload report" &&
            loadingSection === "metrics" &&
            !snapshot?.kpi?.observed?.automatic?.workload) ||
          (name === "Velocity chart" &&
            loadingSection === "velocity" &&
            !data?.velocity) ? (
            <LoadingSection label="Loading sprint data" />
          ) : name === "Sprint report" ? (
            <SprintInsights />
          ) : snapshot && data ? (
            <ReportBody
              key={name}
              name={name}
              snapshot={snapshot}
              data={data}
            />
          ) : (
            unavailable
          )}
        </RechartsThemeProvider>
        {personal && snapshot && data && (
          <p className="text-xs text-muted-foreground mt-auto pt-2">
            Uses current assignments and membership. Ticket filters below apply
            only to the table.
          </p>
        )}
      </section>
    </div>
  );
};
export default ReportsPanel;
