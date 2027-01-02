import Heading from "@atlaskit/heading";
import Tooltip from "@atlaskit/tooltip";
import type { ReactNode } from "react";
import { ComponentIcon, SprintIcon, StopwatchIcon } from "@/lib/icons";
import type { TicketDetails } from "@/types/workspace";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { Priority } from "./LinkedWorkItems";
import { ProfileAvatar } from "./ProfileAvatar";
import { JiraLink } from "./TicketContext";
import { spent } from "./worklog/format";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const Person = ({
  name,
  issue,
  kind,
}: {
  name: string | null;
  issue: string;
  kind: "assignees" | "reporters";
}) => (
  <>
    {name && name !== "Unassigned" && (
      <ProfileAvatar name={name} size="small" id={issue} kind={kind} />
    )}
    <bdi>{name ?? "Unavailable"}</bdi>
  </>
);

const time = (seconds: number | null) =>
  seconds == null ? "Unavailable" : spent(seconds);

const TimeTracking = ({ details }: { details: TicketDetails }) => {
  const {
    originalSeconds: estimate,
    spentSeconds: logged,
    remainingSeconds: remaining,
  } = details;
  const scale = Math.max(estimate ?? 0, (logged ?? 0) + (remaining ?? 0));
  const within = logged != null ? Math.min(logged, estimate ?? logged) : 0;
  const excess = (logged ?? 0) - within;
  return (
    <>
      <Field label="Original estimate">
        <StopwatchIcon label="" />
        <span className="ticket-tag">{time(estimate)}</span>
      </Field>
      <Field label="Time tracking">
        <StopwatchIcon label="" />
        <div className="min-w-0 flex-1 text-[13px] tabular-nums">
          {scale > 0 && logged != null && (
            <div className="logged-bar" aria-hidden>
              <span style={{ width: `${(100 * within) / scale}%` }} />
              {excess > 0 && (
                <span style={{ width: `${(100 * excess) / scale}%` }} />
              )}
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-1">
            <span>
              <span>{time(logged)}</span> logged
            </span>
            <span>
              <span>{time(remaining)}</span> remaining
            </span>
          </div>
          {excess > 0 && (
            <span className="text-xs text-muted-foreground">
              {time(excess)} over estimate
            </span>
          )}
        </div>
      </Field>
    </>
  );
};

export const TicketFields = ({
  details,
  sprintName,
  extra,
  issue,
}: {
  details: TicketDetails;
  sprintName?: string;
  extra?: [string, string][];
  issue: string;
}) => {
  const {
    parent,
    assignee,
    reporter,
    priority,
    points,
    labels,
    versions,
    due,
  } = details;
  return (
    <section className="panel p-5">
      <Heading size="small" as="h2">
        Details
      </Heading>
      <dl className="ticket-fields">
        {parent && (
          <Field label="Parent">
            <IssueTypeIcon item={{ issueType: parent.kind ?? undefined }} />
            <div className="ticket-tag flex min-w-0 items-center gap-1">
              <JiraLink issue={parent.key} label={parent.key} compact />
              {parent.title && (
                <Tooltip
                  content={[parent.title, parent.status]
                    .filter(Boolean)
                    .join(" · ")}
                  tag="span"
                >
                  <bdi className="block truncate">{parent.title}</bdi>
                </Tooltip>
              )}
            </div>
          </Field>
        )}
        <Field label="Assignee">
          <Person name={assignee} kind="assignees" issue={issue} />
        </Field>
        <Field label="Reporter">
          <Person name={reporter} kind="reporters" issue={issue} />
        </Field>
        {priority && (
          <Field label="Priority">
            <Priority value={priority} />
          </Field>
        )}
        {points != null && (
          <Field label="Story points">
            <span className="ticket-tag">{points}</span>
          </Field>
        )}
        {extra?.map(([label, value]) => (
          <Field label={label} key={label}>
            <span className="ticket-tag">{value}</span>
          </Field>
        ))}
        <Field label="Sprint">
          <SprintIcon label="" />
          <span>
            {details.sprints?.join(", ") ||
              sprintName ||
              (details.sprints ? "None" : "Unavailable")}
          </span>
        </Field>
        <Field label="Components">
          <ComponentIcon label="" />
          <span className="ticket-tag">
            {details.components?.join(", ") ||
              (details.components ? "None" : "Unavailable")}
          </span>
        </Field>
        {!!versions?.length && (
          <Field label="Fix versions">{versions.join(", ")}</Field>
        )}
        {!!labels?.length && <Field label="Labels">{labels.join(", ")}</Field>}
        {due && (
          <Field label="Due date">
            <time dateTime={due}>{due}</time>
          </Field>
        )}
        {(!extra ||
          details.originalSeconds != null ||
          details.spentSeconds != null ||
          details.remainingSeconds != null) && (
          <TimeTracking details={details} />
        )}
      </dl>
    </section>
  );
};
