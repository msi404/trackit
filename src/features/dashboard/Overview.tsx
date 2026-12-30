import { useState } from "react";
import type { ChartFilters } from "./chart";
import { useDashboard } from "./context";
import { Summary } from "./Summary";
import { TicketTable } from "./TicketTable";

const Overview = () => {
  const { report } = useDashboard();
  const [filters, setFilters] = useState<ChartFilters>({});
  return (
    <>
      <Summary report={report} filters={filters} onChange={setFilters} />
      <TicketTable
        tickets={report.tickets}
        filters={filters}
        onChange={setFilters}
      />
    </>
  );
};

export default Overview;
