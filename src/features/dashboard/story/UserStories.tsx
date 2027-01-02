import Badge from "@atlaskit/badge";
import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import Checkbox from "@atlaskit/checkbox";
import Heading from "@atlaskit/heading";
import { Pressable } from "@atlaskit/primitives/compiled";
import SectionMessage from "@atlaskit/section-message";
import Textfield from "@atlaskit/textfield";
import { LoadingSection } from "@/components/LoadingSection";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  RefreshIcon,
  SearchIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  StoryIcon,
  SubtasksIcon,
} from "@/lib/icons";
import { errorMessage } from "@/services/workspace";
import type { Scope } from "@/types/workspace";
import { useDashboard } from "../context";
import { StatusBadge } from "../Status";
import { JiraLink } from "../TicketContext";
import { TicketFields } from "../TicketFields";
import "../ticket.css";
import { PlanPreview, StoryBrief } from "./StoryBrief";
import { type Planner, usePlanner, useStoryPanels } from "./usePlanner";
import { useLocalModels } from "./useStoryReview";
import "./story.css";

const StoryList = ({ p }: { p: Planner }) => (
  <section className="story-index" aria-label="Story list">
    <div className="story-search">
      <Textfield
        type="search"
        aria-label="Search stories"
        placeholder="Search stories"
        value={p.filter}
        onChange={(e) => p.setFilter(e.currentTarget.value)}
        elemBeforeInput={
          <span className="ml-2 text-muted-foreground">
            <SearchIcon label="" />
          </span>
        }
      />
      <div className="mt-2 flex items-center justify-between">
        <Checkbox
          label="No subtasks"
          isChecked={p.noTasks}
          onChange={(e) => p.setNoTasks(e.target.checked)}
        />
        <span className="text-xs text-muted-foreground">
          {p.rows.length} of {p.list.data?.length ?? 0}
        </span>
      </div>
    </div>
    <div className="story-rows">
      {p.rows.map((item) => (
        <Pressable
          key={item.key}
          aria-pressed={p.current?.key === item.key}
          onClick={() => p.select(item.key)}
        >
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="story-glyph">
              <StoryIcon label="" size="small" />
            </span>
            {item.key}
            <span className="ml-auto inline-flex items-center gap-1">
              <SubtasksIcon label="Subtasks" size="small" />
              {item.children ?? "?"}
            </span>
          </span>
          <bdi className="story-row-title">{item.title}</bdi>
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={item.status} />
            {p.generating === item.key ? (
              <span className="text-xs text-link">Generating…</span>
            ) : (
              !!p.work[item.key]?.output?.tasks.length && (
                <span className="text-xs text-link">Drafts ready</span>
              )
            )}
          </span>
        </Pressable>
      ))}
      {!p.rows.length && (
        <div className="grid justify-items-start gap-2 p-5">
          <strong>No matching stories</strong>
          <Button
            appearance="subtle"
            onClick={() => {
              p.setNoTasks(false);
              p.setFilter("");
            }}
          >
            Clear filters
          </Button>
        </div>
      )}
    </div>
  </section>
);

const StoryDesk = ({
  scope,
  sample,
  models,
}: {
  scope: Scope;
  sample: boolean;
  models: ReturnType<typeof useLocalModels>;
}) => {
  const p = usePlanner(scope, sample);
  const { list, current, detail, state } = p;
  const { page, showList, toggleList, showDetails, toggleDetails } =
    useStoryPanels();
  const drafts = state.output?.tasks.length ?? 0;
  return (
    <div className="story-page" ref={page}>
      <header className="story-page-head">
        <div>
          <div className="flex items-center gap-3">
            <Heading as="h1" size="xlarge">
              User stories
            </Heading>
            {list.data && <Badge>{list.data.length}</Badge>}
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {scope.project.name} · {scope.sprint?.name ?? "Entire project"} ·
            All assignees
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!!list.dataUpdatedAt && (
            <span className="text-xs text-muted-foreground">
              {list.isFetching
                ? "Refreshing..."
                : `Loaded ${new Date(list.dataUpdatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
            </span>
          )}
          <Button
            iconBefore={RefreshIcon}
            isDisabled={p.refreshing || p.pending}
            onClick={() => void p.refresh()}
          >
            Refresh stories
          </Button>
        </div>
      </header>
      {list.error && (
        <SectionMessage appearance="warning" title="Could not refresh stories">
          {errorMessage(list.error)}
        </SectionMessage>
      )}
      {list.isPending ? (
        <LoadingSection label="Loading user stories" />
      ) : list.data?.length ? (
        <div className="story-layout" data-list={showList || !current}>
          {(showList || !current) && <StoryList p={p} />}
          {current ? (
            <div className="story-reader">
              <section className="story-workspace" aria-label="Selected story">
                <div className="story-banner">
                  <div className="flex items-center gap-2">
                    <IconButton
                      icon={showList ? SidebarCollapseIcon : SidebarExpandIcon}
                      spacing="compact"
                      appearance="subtle"
                      label={showList ? "Hide story list" : "Show story list"}
                      onClick={() => toggleList(!showList)}
                    />
                    <span className="truncate text-sm text-muted-foreground">
                      {scope.project.name}
                    </span>
                    <span aria-hidden>/</span>
                    <span className="story-glyph">
                      <StoryIcon label="User story" />
                    </span>
                    <span className="text-sm font-semibold text-link">
                      <JiraLink issue={current.key} label={current.key} />
                    </span>
                    {!showDetails && (
                      <StatusBadge
                        status={current.status}
                        category={detail.data?.details.statusCategory}
                      />
                    )}
                    <span className="ml-auto">
                      <Button
                        appearance="subtle"
                        spacing="compact"
                        aria-expanded={showDetails}
                        iconAfter={
                          showDetails ? ChevronRightIcon : ChevronLeftIcon
                        }
                        onClick={() => toggleDetails(!showDetails)}
                      >
                        {showDetails ? "Hide details" : "Show details"}
                      </Button>
                    </span>
                  </div>
                  <Heading as="h2" size="large">
                    <bdi>{current.title}</bdi>
                  </Heading>
                  <div className="story-nav">
                    <Pressable
                      aria-pressed={state.view === "story"}
                      onClick={() => p.update({ view: "story" })}
                    >
                      Story details
                    </Pressable>
                    <Pressable
                      aria-pressed={state.view === "drafts"}
                      isDisabled={!state.output || p.generating === current.key}
                      onClick={() => p.update({ view: "drafts" })}
                    >
                      Subtask drafts <Badge>{drafts}</Badge>
                    </Pressable>
                  </div>
                </div>
                {state.view === "drafts" && state.output ? (
                  <PlanPreview key={current.key} p={p} output={state.output} />
                ) : detail.isPending ? (
                  <LoadingSection label="Loading requirements" />
                ) : detail.error ? (
                  <div className="p-5">
                    <SectionMessage
                      appearance="warning"
                      title="Story unavailable"
                    >
                      {errorMessage(detail.error)}{" "}
                      <Button onClick={() => void detail.refetch()}>
                        Try again
                      </Button>
                    </SectionMessage>
                  </div>
                ) : (
                  <StoryBrief
                    key={current.key}
                    p={p}
                    story={current}
                    data={detail.data}
                    models={models}
                  />
                )}
              </section>
              {showDetails && detail.data && !detail.error && (
                <aside
                  className="story-side story-scroll"
                  aria-label="Story properties"
                >
                  <div className="story-status">
                    <StatusBadge
                      status={current.status}
                      category={detail.data.details.statusCategory}
                    />
                  </div>
                  <TicketFields
                    issue={current.key}
                    details={detail.data.details}
                    extra={detail.data.extra}
                    sprintName={scope.sprint?.name}
                  />
                </aside>
              )}
            </div>
          ) : (
            <div className="grid place-items-center p-8 text-muted-foreground">
              Clear a filter to see more stories.
            </div>
          )}
        </div>
      ) : (
        !list.error && (
          <div className="panel grid justify-items-center gap-3 py-16 text-center">
            <StoryIcon label="" />
            <Heading size="medium" as="h2">
              No stories in this selection
            </Heading>
            <p>Choose another sprint or the whole project to find stories.</p>
          </div>
        )
      )}
    </div>
  );
};

const UserStories = () => {
  const { snapshot, sample } = useDashboard();
  const models = useLocalModels();
  if (!snapshot) return <LoadingSection label="Opening stories" />;
  const scope = snapshot.scope;
  return (
    <StoryDesk
      key={JSON.stringify([sample, scope.project.id, scope.sprint?.id])}
      scope={scope}
      sample={sample}
      models={models}
    />
  );
};
export default UserStories;
