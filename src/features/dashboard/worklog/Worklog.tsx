import { useState, useSyncExternalStore } from "react";
import Button from "@atlaskit/button/default/button";
import EmptyState from "@atlaskit/empty-state";
import Lozenge from "@atlaskit/lozenge";
import { MetricText } from "@atlaskit/primitives/compiled";
import SectionMessage from "@atlaskit/section-message";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import Textfield from "@atlaskit/textfield";
import { token } from "@atlaskit/tokens";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { ClockIcon, SearchIcon } from "@/lib/icons";
import type { WorklogReport } from "@/types/workspace";
import { useDashboard } from "../context";
import { ColoredProgressBar } from "../ColoredProgressBar";
import { DisplayMenu } from "../DisplayMenu";
import { PagedList } from "../Pagination";
import { progressColor, spent } from "./format";
import { EntryTable, type WorklogEntry } from "./EntryTable";

const dayFormat: Intl.DateTimeFormatOptions = {
  weekday: "short",
  year: "numeric",
  month: "short",
  day: "numeric",
};
const dayLabel = new Intl.DateTimeFormat("en-US", {
  ...dayFormat,
  timeZone: "UTC",
});

// Keep the current date accurate across midnight, including with Jira sync off.
function subscribeToDate(notify: () => void) {
  let timer: number;
  function schedule() {
    timer = window.setTimeout(
      () => {
        notify();
        schedule();
      },
      60_000 - (Date.now() % 60_000),
    );
  }
  schedule();
  window.addEventListener("focus", notify);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", notify);
  };
}

function DayGroups({ logs }: { logs: WorklogReport }) {
  const localDay = new Intl.DateTimeFormat("en-US", {
    ...dayFormat,
    timeZone: logs.timezone ?? "UTC",
  });
  const today = useSyncExternalStore(subscribeToDate, () =>
    localDay.format(Date.now()),
  );
  return <Groups logs={logs} by="days" today={today} />;
}

function Entries({ logs }: { logs: WorklogReport }) {
  const { report } = useDashboard();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"logged" | "started" | "longest">("logged");
  const query = search.trim().toLowerCase();
  const matches = new Set(
    report.tickets
      .filter((t) => t.title.toLowerCase().includes(query))
      .map((t) => t.key),
  );
  const order = (entry: WorklogEntry) => {
    if (sort === "longest") return entry.seconds;
    if (sort === "started") return Date.parse(entry.started);
    return entry.loggedAt ? Date.parse(entry.loggedAt) : -Infinity;
  };
  const rows = logs.entries
    .filter(
      (e) =>
        matches.has(e.key) ||
        e.key.toLowerCase().includes(query) ||
        ("#" + e.id).includes(query),
    )
    .sort(
      (a, b) =>
        order(b) - order(a) || Date.parse(b.started) - Date.parse(a.started),
    );
  return (
    <div className="w-full min-w-0">
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <div className="w-72 max-w-full">
          <Textfield
            type="search"
            aria-label="Search worklogs"
            placeholder="Ticket, summary or worklog ID"
            elemBeforeInput={
              <span className="ml-2">
                <SearchIcon label="" size="small" />
              </span>
            }
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
        </div>
        <DisplayMenu
          label="Sort worklogs"
          icon={ClockIcon}
          value={sort}
          options={[
            { value: "logged", label: "Latest logged" },
            { value: "started", label: "Latest work start" },
            { value: "longest", label: "Longest first" },
          ]}
          onChange={setSort}
        />
      </div>
      <EntryTable key={sort + query} entries={rows} zone={logs.timezone} />
    </div>
  );
}

function TimeProgress({
  name,
  total,
  byDay,
}: {
  name: string;
  total: WorklogReport["tickets"][string];
  byDay: boolean;
}) {
  const { targetSeconds: target } = total;
  const seconds = byDay ? total.seconds : total.jiraSeconds;
  if (seconds === undefined) {
    return (
      <span className="text-[13px] text-muted-foreground">
        Jira total unavailable
        {target != null && " / " + spent(target) + " estimated"}
      </span>
    );
  }
  const logged = spent(seconds);
  if (!target) {
    return (
      <div className="flex flex-wrap justify-between gap-1">
        <strong>{logged}</strong>
        <span className="text-[13px] text-muted-foreground">
          {target === 0
            ? "Original estimate 0m"
            : "Original estimate unavailable"}
        </span>
      </div>
    );
  }
  const limit = spent(target);
  const over = seconds > target;
  const ratio = seconds / target;
  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-1">
        <span>
          <strong>{logged}</strong>
          <span className="text-muted-foreground"> / {limit}</span>
        </span>
        <span
          className={
            over
              ? "text-[13px] font-semibold"
              : "text-[13px] text-muted-foreground"
          }
        >
          {over
            ? spent(seconds - target) + " over"
            : seconds === target
              ? byDay
                ? "Target reached"
                : "At estimate"
              : spent(target - seconds) + " left"}
        </span>
      </div>
      <div className="relative overflow-hidden rounded-full">
        <ColoredProgressBar
          color={progressColor(!byDay && over ? 1 : ratio)}
          value={Math.min(1, ratio)}
          ariaLabel={
            name +
            ", " +
            logged +
            (byDay
              ? " logged against "
              : " logged by all contributors against ") +
            limit +
            (byDay ? " daily target" : " original estimate")
          }
        />
        {!byDay && over && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 right-0"
            style={{
              width: ((seconds - target) / seconds) * 100 + "%",
              backgroundColor: token("color.chart.orange.bold", "#f38a3f"),
            }}
          />
        )}
      </div>
    </>
  );
}

function Groups({
  logs,
  by,
  today,
}: {
  logs: WorklogReport;
  by: "days" | "tickets";
  today?: string;
}) {
  const { report } = useDashboard();
  const [selected, setSelected] = useState<string>();
  const tickets = new Map(report.tickets.map((t) => [t.key, t.title]));
  const byDay = by === "days";
  const groups = Object.entries(logs[by]).sort(([a, left], [b, right]) =>
    byDay
      ? b.localeCompare(a)
      : right.seconds - left.seconds || a.localeCompare(b),
  );
  return (
    <div className="mt-3 w-full min-w-0">
      {!byDay && (
        <p className="mb-3 text-[13px] text-muted-foreground">
          Jira totals include all contributors across all dates. Your time and
          entries cover the selected period.
        </p>
      )}
      <div className="mb-2 flex items-center gap-3 text-xs font-semibold text-muted-foreground">
        <span className="flex-1">{byDay ? "Work date" : "Ticket"}</span>
        {!byDay && <span className="w-20 text-right">Your time</span>}
        <span className="w-2/5 min-w-56">
          {byDay
            ? "Time logged / daily target"
            : "Jira total / original estimate"}
        </span>
        <span className="w-32 pr-3 text-right">Your entries</span>
      </div>
      <PagedList
        items={groups}
        noun={byDay ? "day" : "ticket"}
        label="Worklog totals"
      >
        {(page) =>
          page.map(([key, total]) => {
            const open = key === selected;
            const name = byDay ? dayLabel.format(new Date(key)) : key;
            const current = byDay && name === today;
            return (
              <section key={key} className="border-t py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-36 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>
                        {byDay ? (
                          <time
                            dateTime={key}
                            aria-current={current ? "date" : undefined}
                          >
                            {name}
                          </time>
                        ) : (
                          name
                        )}
                      </strong>
                      {current && (
                        <Lozenge appearance="information">Today</Lozenge>
                      )}
                    </div>
                    {!byDay && (
                      <p className="truncate text-[13px] text-muted-foreground">
                        {tickets.get(key)}
                      </p>
                    )}
                  </div>
                  {!byDay && (
                    <strong className="w-20 text-right">
                      {spent(total.seconds)}
                    </strong>
                  )}
                  <div className="w-2/5 min-w-56">
                    <TimeProgress name={name} total={total} byDay={byDay} />
                  </div>
                  <div className="w-32 text-right">
                    <Button
                      appearance="subtle"
                      aria-label={name + " worklog entries"}
                      aria-expanded={open}
                      onClick={() => setSelected(open ? undefined : key)}
                    >
                      {open ? "Hide" : "View"} {total.count}{" "}
                      {total.count === 1 ? "entry" : "entries"}
                    </Button>
                  </div>
                </div>
                {open && (
                  <div className="mt-2">
                    <EntryTable
                      entries={logs.entries
                        .filter((e) => (byDay ? e.day : e.key) === key)
                        .sort(
                          (a, b) =>
                            Date.parse(b.started) - Date.parse(a.started),
                        )}
                      zone={logs.timezone}
                    />
                  </div>
                )}
              </section>
            );
          })
        }
      </PagedList>
    </div>
  );
}

export default function Worklog() {
  const { snapshot, refreshing } = useDashboard();
  const logs = snapshot?.worklogs;
  if (!logs)
    return (
      <EmptyState
        header={
          refreshing
            ? "Checking Jira for worklogs…"
            : "No worklog details in this snapshot"
        }
        description="Refresh from Jira to load individual time entries."
      />
    );
  const partial = logs.unavailable.length > 0;
  const date = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: logs.timezone ?? "UTC",
  });
  return (
    <div className="space-y-4">
      {partial && (
        <SectionMessage appearance="warning" title="Incomplete worklog">
          Entries and totals exclude tickets with unreadable worklogs. Refresh
          to retry.
          <p>{logs.unavailable.join(", ")}</p>
        </SectionMessage>
      )}
      <section className="panel px-5 py-4" aria-label="Worklog summary">
        <p className="text-[13px] text-muted-foreground">
          {logs.start
            ? "Work started on your assigned tickets from " +
              date.format(new Date(logs.start)) +
              " – " +
              date.format(new Date(logs.through))
            : "All work on currently assigned tickets through " +
              date.format(new Date(logs.through))}
          {" · "}
          {logs.timezone ?? "UTC (Jira time zone unavailable)"}
        </p>
        {!logs.start && snapshot?.scope.sprint && (
          <p>
            Sprint dates are unavailable. Entries may fall outside this sprint.
          </p>
        )}
        {(!!logs.entries.length || !partial) && (
          <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
            {[
              [
                partial ? "Known time" : "Your time logged",
                spent(logs.seconds),
              ],
              ["Entries", logs.entries.length],
              ["Tickets", Object.keys(logs.tickets).length],
              ["Days with work", Object.keys(logs.days).length],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="mb-1 text-[13px] text-muted-foreground">
                  {label}
                </dt>
                <dd>
                  <MetricText size="large">{value}</MetricText>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {logs.entries.length ? (
        <section className="panel p-4" aria-label="Personal worklog">
          <Tabs id="personal-worklog">
            <SegmentedTabList>
              <Tab>By day</Tab>
              <Tab>By ticket</Tab>
              <Tab>Entries</Tab>
            </SegmentedTabList>
            <TabPanel>
              <DayGroups logs={logs} />
            </TabPanel>
            <TabPanel>
              <Groups logs={logs} by="tickets" />
            </TabPanel>
            <TabPanel>
              <Entries logs={logs} />
            </TabPanel>
          </Tabs>
        </section>
      ) : (
        <EmptyState
          header={
            partial
              ? "No entries available from the readable tickets"
              : "No personal worklogs in this period"
          }
        />
      )}
    </div>
  );
}
