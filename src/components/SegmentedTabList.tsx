import { TabList, type TabListProps } from "@atlaskit/tabs";
import "./segmented-tabs.css";

export function SegmentedTabList({ children }: TabListProps) {
  return (
    <div className="segmented-tabs">
      <TabList>{children}</TabList>
    </div>
  );
}
