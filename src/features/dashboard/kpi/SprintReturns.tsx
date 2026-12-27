import { useState } from "react";
import Button from "@atlaskit/button/default/button";
import Lozenge from "@atlaskit/lozenge";
import type { SprintEvidence } from "@/types/kpi";
import { useDashboard } from "../context";

export function SprintReturns({ evidence }: { evidence: SprintEvidence }) {
  const { report, open, activityDate } = useDashboard();
  const [selected, select] = useState<"during" | "before" | "after">("during");
  const tickets = new Map(report.tickets.map((ticket) => [ticket.key, ticket]));
  const { start, through, returns, outside } = evidence;
  if (!returns) return null;
  const groups = [
    { id: "during", name: "During sprint", events: returns },
    { id: "before", name: "Before sprint", events: outside?.before ?? [] },
    { id: "after", name: "After sprint", events: outside?.after ?? [] },
  ] as const;
  const { id: period, events } =
    groups.find((g) => g.id === selected && g.events.length) ?? groups[0];
  return (
    <div className="w-full text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
        <strong>{report.name}</strong>
        {start && through && (
          <span className="text-muted-foreground">
            <time dateTime={start}>{activityDate(start)}</time> –{" "}
            <time dateTime={through}>{activityDate(through)}</time>
          </span>
        )}
      </div>
      <div
        role="group"
        aria-label="Return dates"
        className="my-3 flex flex-wrap gap-2"
      >
        {groups.map((g) =>
          g.id === "during" || g.events.length > 0 ? (
            <Button
              key={g.id}
              spacing="compact"
              isSelected={period === g.id}
              onClick={() => select(g.id)}
            >
              {g.name} ({g.events.length})
            </Button>
          ) : null,
        )}
      </div>
      {period !== "during" ? (
        <p className="mb-2 text-muted-foreground">
          These returns are outside {report.name} and excluded from its
          automatic Quality score.
        </p>
      ) : !events.length ? (
        <p className="text-muted-foreground">
          No code review or QA returns during {report.name} as of this snapshot.
        </p>
      ) : null}
      <div className="max-h-72 overflow-auto">
        {events.map((event, index) => {
          const ticket = tickets.get(event.key);
          return (
            <div
              key={index}
              className="flex flex-wrap items-center gap-3 border-b py-2"
            >
              {ticket ? (
                <Button spacing="compact" onClick={() => open(ticket)}>
                  {event.key}
                </Button>
              ) : (
                event.key
              )}
              <Lozenge
                appearance={
                  event.kind === "Environment" ? "neutral" : "information"
                }
              >
                {event.kind === "Environment"
                  ? "Environment · excluded"
                  : event.kind === "Qa"
                    ? "QA"
                    : "Code review"}
              </Lozenge>
              <span>
                {event.from} → {event.to}
              </span>
              <time
                dateTime={event.at}
                className="ml-auto text-muted-foreground"
              >
                {activityDate(event.at)}
              </time>
            </div>
          );
        })}
      </div>
    </div>
  );
}
