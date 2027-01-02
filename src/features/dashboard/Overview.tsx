import { useNavigate, useSearch } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import type { ChartFilters } from "./chart";
import { useDashboard } from "./context";
import { NoTickets } from "./NoTickets";
import { Summary } from "./Summary";
import { TicketTable } from "./TicketTable";

const ReportsPanel = lazy(() => import("./reports/ReportsPanel"));

export const TicketList = () => {
  const { report } = useDashboard();
  return <TicketTable tickets={report.tickets} />;
};

const Overview = () => {
  const { report } = useDashboard();
  const { report: reportName } = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const sprintReport = reportName === "Sprint report";
  const hasTickets = report.tickets.length > 0;
  const [filters, setFilters] = useState<ChartFilters>({});
  return (
    <>
      {hasTickets ? (
        <Summary
          report={report}
          filters={filters}
          onChange={(next) => {
            setFilters(next);
            if (sprintReport) void navigate({ to: "/", replace: true });
          }}
        />
      ) : (
        <NoTickets />
      )}
      <Suspense fallback={<p role="status">Loading reports...</p>}>
        <ReportsPanel />
      </Suspense>
      {hasTickets && !sprintReport && (
        <TicketTable
          tickets={report.tickets}
          filters={filters}
          onChange={setFilters}
        />
      )}
    </>
  );
};

export default Overview;
