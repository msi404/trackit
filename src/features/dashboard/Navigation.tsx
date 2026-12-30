import { useSetColorMode } from "@atlaskit/app-provider";
import Badge from "@atlaskit/badge";
import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import Lozenge from "@atlaskit/lozenge";
import { ButtonItem, CustomItem, MenuGroup, Section } from "@atlaskit/menu";
import { Link, useNavigate } from "@tanstack/react-router";
import type { WorkspaceController } from "@/features/onboarding/useWorkspace";
import {
  AddIcon,
  ArrowLeftIcon,
  ClockIcon,
  CommentIcon,
  DataFlowIcon,
  InfoIcon,
  InsightsIcon,
  ProjectIcon,
  ScorecardIcon,
  SettingsIcon,
  ShieldIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SprintIcon,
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
  { to: "/insights", title: "Sprint insights", icon: InsightsIcon },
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
        {c.current && !c.data?.sample && (
          <IconButton
            appearance="subtle"
            icon={SettingsIcon}
            ref={c.settingsTrigger}
            label="Jira settings"
            isDisabled={!!c.activity}
            onClick={() => c.show("manage")}
          />
        )}
      </div>
    </header>
  );
};

export const Sidebar = ({
  path,
  report,
  expanded,
  status,
  filter,
}: {
  path: string;
  report: Report;
  expanded: boolean;
  status: string;
  filter: (next: string) => void;
}) => {
  const navigate = useNavigate();
  const counts = currentStatusCounts(report.tickets);
  function goToStatus(next: string) {
    filter(next);
    if (path !== "/") void navigate({ to: "/" });
  }
  return (
    <nav className="sidebar" aria-label="Workspace" id="workspace-nav">
      <MenuGroup>
        <Section title={expanded ? "Workspace" : undefined}>
          {pages.map(({ to, title, icon: Icon }) => (
            <CustomItem
              key={to}
              component={Link}
              to={to}
              activeOptions={{ exact: true }}
              aria-label={title}
              title={title}
              isSelected={to === path}
              iconBefore={<Icon label="" />}
            >
              {expanded ? title : <span className="sr-only">{title}</span>}
            </CustomItem>
          ))}
        </Section>
        {expanded && counts.size > 0 && (
          <Section title="Current status" hasSeparator>
            <ButtonItem
              isSelected={path === "/" && !status}
              iconBefore={<WorkItemsIcon label="" />}
              iconAfter={<Badge max={false}>{report.tickets.length}</Badge>}
              onClick={() => goToStatus("")}
            >
              All tickets
            </ButtonItem>
            {[...counts].map(([name, count]) => (
              <ButtonItem
                key={name}
                isSelected={path === "/" && name === status}
                shouldTitleWrap
                iconBefore={
                  <span
                    className="status-key"
                    style={{ background: statusColor(name) }}
                  />
                }
                iconAfter={<Badge max={false}>{count}</Badge>}
                onClick={() =>
                  goToStatus(name === status && path === "/" ? "" : name)
                }
              >
                {name}
              </ButtonItem>
            ))}
          </Section>
        )}
      </MenuGroup>
      {expanded && (
        <p className="mt-auto flex items-center gap-2 px-3 pt-6 text-xs text-muted-foreground">
          <ShieldIcon label="" />
          Read-only access
        </p>
      )}
    </nav>
  );
};
