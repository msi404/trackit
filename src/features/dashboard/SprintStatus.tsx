import Lozenge from "@atlaskit/lozenge";
import type { Snapshot, Sprint } from "@/types/workspace";
import { dateLabel } from "./format";

const states = {
  active: { label: "Active", appearance: "information" },
  closed: { label: "Closed", appearance: "success" },
  future: { label: "Future", appearance: "discovery" },
  unknown: { label: "Unknown", appearance: "neutral" },
} as const;

export function sprintStatus(sprint: Sprint) {
  return states[sprint.details?.state ?? "unknown"];
}

export function SprintStatus({ sprint }: { sprint: Sprint }) {
  const { label, appearance } = sprintStatus(sprint);
  return (
    <span
      className="inline-flex shrink-0"
      role="status"
      aria-label="Sprint status"
    >
      <Lozenge appearance={appearance}>{label}</Lozenge>
    </span>
  );
}

export function SprintSummary({ snapshot }: { snapshot: Snapshot }) {
  const sprint = snapshot.scope.sprint;
  if (!sprint) return null;
  const details = sprint.details;
  const team = snapshot.kpi?.observed?.automatic?.team;
  const dates = [
    [
      details?.state === "future" ? "Planned start" : "Started",
      details?.startDate,
    ],
    ["Planned end", details?.endDate],
    ["Closed", details?.completeDate],
  ] as const;
  return (
    <section
      aria-label="Sprint overview"
      className="panel flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3"
    >
      <div className="mr-auto flex flex-wrap items-center gap-2">
        <strong className="[overflow-wrap:anywhere]">{sprint.name}</strong>
        <SprintStatus sprint={sprint} />
      </div>
      {!details && (
        <span className="text-xs text-muted-foreground">
          Sprint status unavailable in this snapshot.
        </span>
      )}
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {dates.map(
          ([label, date]) =>
            date && (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd>
                  <time dateTime={date}>{dateLabel(date)}</time>
                </dd>
              </div>
            ),
        )}
        {team && team.done !== null && team.total !== null && (
          <div>
            <dt className="text-xs text-muted-foreground">
              Team sub-tasks done
            </dt>
            <dd>
              {team.done} of {team.total}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
