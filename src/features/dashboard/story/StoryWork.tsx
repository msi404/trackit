import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import Tooltip from "@atlaskit/tooltip";
import { useState } from "react";
import type { StoryDetail } from "@/services/planning";
import { ColoredProgressBar } from "../ColoredProgressBar";
import { LinkedWorkItems } from "../LinkedWorkItems";
import { Attachments } from "../TicketDescription";

const Completion = ({
  counts,
}: {
  counts: NonNullable<StoryDetail["progress"]>;
}) => {
  const total = counts.done + counts.active + counts.todo + counts.unknown;
  if (!total) return null;
  const parts = [
    { name: "Done", count: counts.done, color: "var(--ds-chart-success)" },
    {
      name: "In progress",
      count: counts.active,
      color: "var(--ds-chart-brand)",
    },
    { name: "To do", count: counts.todo, color: "var(--ds-chart-neutral)" },
    { name: "Unknown", count: counts.unknown, color: "var(--ds-border-bold)" },
  ];
  return (
    <div className="grid gap-1">
      <span className="text-sm text-muted-foreground">
        {Math.floor((counts.done * 100) / total)}% Done · {counts.done} of{" "}
        {total}
        {counts.unknown > 0 && ` · ${counts.unknown} unknown`}
      </span>
      <div className="flex gap-px overflow-hidden rounded-full">
        {parts
          .filter((p) => p.count > 0)
          .map(({ name, count, color }) => (
            <div key={name} style={{ flex: count }}>
              <Tooltip content={`${name} · ${count} of ${total}`}>
                <ColoredProgressBar
                  ariaLabel={`${name} · ${count} of ${total}`}
                  value={1}
                  color={color}
                />
              </Tooltip>
            </div>
          ))}
      </div>
    </div>
  );
};

export const StoryWork = ({
  data,
  issue,
}: {
  data: StoryDetail;
  issue: string;
}) => {
  const [expanded, expand] = useState(false);
  const files = data.details.attachments;
  return (
    <>
      {!!files?.length && (
        <div className="story-files">
          <Attachments
            issue={issue}
            files={expanded ? files : files.slice(0, 5)}
          />
          {files.length > 5 && (
            <Button
              appearance="subtle"
              spacing="compact"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? "Show fewer attachments" : "Show more attachments"} ·{" "}
              {expanded ? files.length : 5} of {files.length}
            </Button>
          )}
        </div>
      )}
      {data.existing && (
        <section className="story-block">
          <Heading as="h3" size="small">
            Subtasks
          </Heading>
          {data.progress && <Completion counts={data.progress} />}
          {data.existing.length ? (
            <LinkedWorkItems
              ticket={{ key: issue, links: data.existing }}
              subtaskPoints={data.points}
            />
          ) : (
            <p className="text-muted-foreground">No subtasks yet.</p>
          )}
        </section>
      )}
      {!!data.links.length && (
        <section className="story-block">
          <Heading as="h3" size="small">
            Linked work items
          </Heading>
          <LinkedWorkItems ticket={{ key: issue, links: data.links }} />
        </section>
      )}
    </>
  );
};
