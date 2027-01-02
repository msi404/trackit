import Heading from "@atlaskit/heading";
import { InsightsIcon } from "@/lib/icons";

export const ChartHeading = ({ children }: { children: string }) => (
  <div className="flex items-center gap-2">
    <span className="chart-heading-icon">
      <InsightsIcon label="" size="small" />
    </span>
    <Heading size="small" as="h2">
      {children}
    </Heading>
  </div>
);
