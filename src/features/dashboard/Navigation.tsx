import { useSetColorMode } from "@atlaskit/app-provider";
import Badge from "@atlaskit/badge";
import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import Lozenge from "@atlaskit/lozenge";
import { ButtonMenuItem } from "@atlaskit/side-nav-items/button-menu-item";
import { LinkMenuItem } from "@atlaskit/side-nav-items/link-menu-item";
import { MenuList } from "@atlaskit/side-nav-items/menu-list";
import {
  MenuSection,
  MenuSectionHeading,
} from "@atlaskit/side-nav-items/menu-section";
import { createLink, Link, useNavigate } from "@tanstack/react-router";
import type { WorkspaceController } from "@/features/onboarding/useWorkspace";
import {
  AddIcon,
  ArrowLeftIcon,
  ClockIcon,
  CommentIcon,
  DataFlowIcon,
  InfoIcon,
  ProjectIcon,
  ScorecardIcon,
  SettingsIcon,
  ShieldIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SprintIcon,
  StoryIcon,
  ThemeIcon,
  WorkItemsIcon,
} from "@/lib/icons";
import type { Report } from "@/types/workspace";
import { currentStatusCounts } from "./activity";
import { DisplayMenu } from "./DisplayMenu";
import { statusColor } from "./format";
import { SprintStatus } from "./SprintStatus";
import { scopeOptions } from "./scopeOptions";

export const pages = [
  { to: "/", title: "Overview", icon: WorkItemsIcon },
  { to: "/stories", title: "User stories", icon: StoryIcon },
  { to: "/worklog", title: "Worklog", icon: ClockIcon },
  { to: "/tree", title: "Node view", icon: DataFlowIcon },
  { to: "/pending", title: "Pending review", icon: CommentIcon },
  { to: "/kpi", title: "KPI Center", icon: ScorecardIcon },
] as const;

export const modes = ["auto", "light", "dark"] as const;
type Mode = (typeof modes)[number];

const ScopeControls = ({
  controller: c,
}: {
  controller: WorkspaceController;
}) => {
  if (!c.data || !c.current) return null;
  const { snapshots, sample, connected } = c.data;
  const project = c.current.scope.project;
  const { projects, scopes } = scopeOptions(snapshots, project);
  return (
    <div className="flex min-w-0 items-center gap-1">
      <DisplayMenu
        label="Project"
        icon={ProjectIcon}
        value={project.id}
        options={projects}
        disabled={!!c.activity}
        onChange={(id) =>
          c.select(snapshots.findIndex((s) => s.scope.project.id === id))
        }
      />
      <span aria-hidden className="text-muted-foreground">
        /
      </span>
      <DisplayMenu
        label="Sprint"
        icon={SprintIcon}
        value={c.selected}
        options={scopes}
        disabled={!!c.activity}
        onChange={c.select}
      />
      {c.current.scope.sprint && (
        <SprintStatus sprint={c.current.scope.sprint} />
      )}
      {!sample && connected && (
        <IconButton
          appearance="subtle"
          icon={AddIcon}
          label="Track another project or sprint"
          isDisabled={!!c.activity}
          onClick={() => c.show("choose")}
        />
      )}
    </div>
  );
};

export const Header = ({
  controller: c,
  about,
  expanded,
  toggle,
  mode,
  choose,
}: {
  controller: WorkspaceController;
  about: boolean;
  expanded: boolean;
  toggle: () => void;
  mode: Mode;
  choose: (value: Mode) => void;
}) => {
  const setColorMode = useSetColorMode();
  return (
    <header className="topbar flex items-center gap-2 border-b px-4">
      {c.current && (
        <IconButton
          appearance="subtle"
          label={expanded ? "Collapse sidebar" : "Expand sidebar"}
          icon={expanded ? SidebarCollapseIcon : SidebarExpandIcon}
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls="workspace-nav"
        />
      )}
      <Link className="brand" to="/">
        <img src="/trackit.svg" width="32" height="32" alt="" /> Trackit
      </Link>
      {c.current && (
        <div className="ml-2 border-l pl-2">
          <ScopeControls controller={c} />
        </div>
      )}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {c.data?.sample ? (
          <Lozenge appearance="discovery">Sample data</Lozenge>
        ) : (
          c.current &&
          (c.data?.connected ? (
            <span
              title={c.data.site ?? ""}
              className="site-label flex min-w-0 items-center gap-2 text-muted-foreground"
            >
              <ShieldIcon label="Read-only" />
              <span className="truncate">{c.data.site ?? "Jira Cloud"}</span>
            </span>
          ) : (
            <Button
              appearance="primary"
              isDisabled={!!c.activity}
              onClick={() => c.show("connect")}
            >
              Connect Jira
            </Button>
          ))
        )}
        {!c.current && about ? (
          <Link className="report-link shrink-0" to="/">
            <ArrowLeftIcon label="" /> Back to Trackit
          </Link>
        ) : (
          <Link
            className="report-link shrink-0 rounded px-1.5 py-1.5 aria-[current=page]:bg-[var(--ds-background-selected)]"
            to="/about"
          >
            <InfoIcon label="" size="small" /> About
          </Link>
        )}
        <DisplayMenu
          label="Appearance"
          icon={ThemeIcon}
          iconOnly
          value={mode}
          options={[
            { value: "auto", label: "Match Windows" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onChange={(next) => {
            choose(next);
            setColorMode(next);
          }}
        />
        {c.current && (
          <IconButton
            appearance="subtle"
            icon={SettingsIcon}
            ref={c.settingsTrigger}
            label={c.data?.sample ? "Settings" : "Jira settings"}
            isDisabled={!!c.activity}
            onClick={() => c.show("manage")}
          />
        )}
      </div>
    </header>
  );
};

const SidebarLink = createLink(LinkMenuItem);

export const Sidebar = ({
  path,
  localAi,
  report,
  expanded,
  status,
  filter,
}: {
  path: string;
  localAi: boolean;
  report: Report;
  expanded: boolean;
  status: string;
  filter: (next: string) => void;
}) => {
  const navigate = useNavigate();
  const counts = currentStatusCounts(report.tickets);
  const list = path === "/tickets";
  function goToStatus(next: string) {
    filter(next);
    if (!list) void navigate({ to: "/tickets" });
  }
  return (
    <nav className="sidebar" aria-label="Workspace" id="workspace-nav">
      <MenuSection>
        {expanded && <MenuSectionHeading>Workspace</MenuSectionHeading>}
        <MenuList>
          {pages
            .filter(({ to }) => localAi || to !== "/stories")
            .map(({ to, title, icon: Icon }) => (
              <SidebarLink
                key={to}
                to={to}
                activeOptions={{ exact: true, includeSearch: false }}
                isSelected={to === path}
                elemBefore={<Icon label="" />}
              >
                {title}
              </SidebarLink>
            ))}
        </MenuList>
      </MenuSection>
      {expanded && counts.size > 0 && (
        <MenuSection>
          <MenuSectionHeading>Current status</MenuSectionHeading>
          <MenuList>
            <ButtonMenuItem
              type="location"
              isSelected={list && !status}
              elemBefore={<WorkItemsIcon label="" />}
              elemAfter={<Badge max={false}>{report.tickets.length}</Badge>}
              onClick={() => goToStatus("")}
            >
              All tickets{" "}
              <span className="sr-only">{report.tickets.length}</span>
            </ButtonMenuItem>
            {[...counts].map(([name, count]) => (
              <ButtonMenuItem
                key={name}
                type="location"
                isSelected={list && name === status}
                elemBefore={
                  <span
                    className="status-key"
                    style={{ background: statusColor(name) }}
                  />
                }
                elemAfter={<Badge max={false}>{count}</Badge>}
                onClick={() => goToStatus(name)}
              >
                {name} <span className="sr-only">{count}</span>
              </ButtonMenuItem>
            ))}
          </MenuList>
        </MenuSection>
      )}
      {expanded && (
        <p className="mt-auto flex items-center gap-2 px-3 pt-6 text-xs text-muted-foreground">
          <ShieldIcon label="" />
          Read-only access
        </p>
      )}
    </nav>
  );
};
