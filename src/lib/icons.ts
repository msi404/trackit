import ExternalLinkIconModule from "@atlaskit/icon/core/link-external";
import ChevronDownIconModule from "@atlaskit/icon/core/chevron-down";
import ClockIconModule from "@atlaskit/icon/core/clock";
import ThemeIconModule from "@atlaskit/icon/core/theme";
import SidebarExpandIconModule from "@atlaskit/icon/core/sidebar-expand";
import SidebarCollapseIconModule from "@atlaskit/icon/core/sidebar-collapse";
import DashboardIconModule from "@atlaskit/icon/core/dashboard";
import CommentIconModule from "@atlaskit/icon/core/comment";
import InfoIconModule from "@atlaskit/icon/core/information-circle";
import ArrowLeftIconModule from "@atlaskit/icon/core/arrow-left";
import DecisionIconModule from "@atlaskit/icon/core/decision";
import DataFlowIconModule from "@atlaskit/icon/core/data-flow";
import LinkIconModule from "@atlaskit/icon/core/link";
import ProjectIconModule from "@atlaskit/icon/core/project";
import SprintIconModule from "@atlaskit/icon/core/sprint";
import AddIconModule from "@atlaskit/icon/core/add";
import SettingsIconModule from "@atlaskit/icon/core/settings";
import ShieldIconModule from "@atlaskit/icon/core/shield";
import WorkItemsIconModule from "@atlaskit/icon/core/work-items";
import ChevronRightIconModule from "@atlaskit/icon/core/chevron-right";
import ArrowRightIconModule from "@atlaskit/icon/core/arrow-right";
import SearchIconModule from "@atlaskit/icon/core/search";
import FilterIconModule from "@atlaskit/icon/core/filter";
import CloseIconModule from "@atlaskit/icon/core/close";
import RefreshIconModule from "@atlaskit/icon/core/refresh";
// Atlaskit publishes its core glyphs as CommonJS. Vite 8 and test runners
// can expose either the glyph or its default export in an ESM project.
function icon<T>(entry: T | { default: T }): T {
  return typeof entry === "object" && entry !== null && "default" in entry
    ? entry.default
    : entry;
}
export const ChevronDownIcon = icon(ChevronDownIconModule);
export const ClockIcon = icon(ClockIconModule);
export const ThemeIcon = icon(ThemeIconModule);
export const SidebarExpandIcon = icon(SidebarExpandIconModule);
export const SidebarCollapseIcon = icon(SidebarCollapseIconModule);
export const DashboardIcon = icon(DashboardIconModule);
export const CommentIcon = icon(CommentIconModule);
export const InfoIcon = icon(InfoIconModule);
export const ArrowLeftIcon = icon(ArrowLeftIconModule);
export const DecisionIcon = icon(DecisionIconModule);
export const DataFlowIcon = icon(DataFlowIconModule);
export const LinkIcon = icon(LinkIconModule);
export const ProjectIcon = icon(ProjectIconModule);
export const SprintIcon = icon(SprintIconModule);
export const AddIcon = icon(AddIconModule);
export const SettingsIcon = icon(SettingsIconModule);
export const ShieldIcon = icon(ShieldIconModule);
export const WorkItemsIcon = icon(WorkItemsIconModule);
export const ChevronRightIcon = icon(ChevronRightIconModule);
export const ArrowRightIcon = icon(ArrowRightIconModule);
export const SearchIcon = icon(SearchIconModule);
export const FilterIcon = icon(FilterIconModule);
export const CloseIcon = icon(CloseIconModule);
export const RefreshIcon = icon(RefreshIconModule);
export const ExternalLinkIcon = icon(ExternalLinkIconModule);
