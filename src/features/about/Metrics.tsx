import Heading from "@atlaskit/heading";
import { MetricText } from "@atlaskit/primitives/compiled";
import { useState } from "react";
import { DisplayMenu } from "@/features/dashboard/DisplayMenu";
import {
  duration,
  reasonColors,
  type TimeUnit,
  timeUnits,
} from "@/features/dashboard/format";
import { ClockIcon } from "@/lib/icons";
import type { Reason } from "@/types/workspace";

const reasons: Record<Reason, string> = {
  Bug: "A check failed or the observed result differs from what was expected.",
  Clarification:
    "Someone needs an explanation, test instructions or steps to reproduce a problem.",
  "Business question":
    "The team needs a decision on scope, a business rule or an approval.",
  "Dependency blocker": "Progress depends on another ticket, team or service.",
  "Test environment":
    "The environment used for testing is down, unstable or misconfigured.",
  "Missing access":
    "Someone needs credentials, permissions or a test account to continue.",
  "Missing test data":
    "Testing requires records or sample data that are missing or unusable.",
  "Deployment delay":
    "The team is waiting for a build, fix or release to reach the target environment.",
  "Accidental move":
    "A comment confirms that someone moved the ticket to Pending by mistake.",
  Uncategorized:
    "The evidence is missing, conflicting or outside the other categories.",
};

export const PendingGuide = () => {
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          Why did the ticket return?
        </Heading>
        <p className="mt-2">
          Each move into Pending counts once. A ticket that returns twice can
          have two different reasons.
        </p>
        <dl className="mt-5 space-y-4">
          {Object.entries(reasons).map(([reason, description]) => (
            <div key={reason}>
              <dt className="flex items-center gap-2 font-semibold">
                <span
                  className="chart-key"
                  style={{ background: reasonColors[reason as Reason] }}
                />
                {reason}
              </dt>
              <dd className="mt-1 pl-[18px] text-muted-foreground">
                {description}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          How to check a suggestion
        </Heading>
        <div className="guide-copy">
          <p>
            <strong>Reviewed</strong> counts the distinct comments examined
            across the ticket. <strong>Cited</strong> counts the comments that
            support or challenge the explanation for this particular visit.
          </p>
          <p>
            Open <strong>History</strong> and select a source to jump to its
            original author, time and text. The <strong>Comments</strong> tab
            keeps the whole conversation visible when you filter the timeline.
          </p>
          <p>
            A comment from the preceding status can explain a move. A later
            reply can correct it, even after a quick exit. A successful retest
            can follow a genuine failure. An explicit retraction can change the
            suggestion.
          </p>
        </div>
        <div className="guide-result mt-5">
          <strong>Reason and responsibility are separate</strong>
          <p className="mt-1">
            “Bug” describes a failure. “Likely area” points to where to
            investigate, such as the backend. Trackit never assigns personal
            fault or deducts KPI points.
          </p>
        </div>
      </section>
    </div>
  );
};

const weekendMs = 65 * 60 * 60 * 1000;

export const TimeGuide = () => {
  const [unit, choose] = useState<TimeUnit>("Hours");
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          Which tickets count?
        </Heading>
        <div className="guide-copy">
          <p>
            Trackit includes tickets assigned to you in the chosen project or
            sprint at the last sync. A linked ticket only adds time if it meets
            those same conditions.
          </p>
          <p>
            The sprint selects tickets. Each timeline starts at creation, so it
            can include time before the sprint began. Incomplete histories are
            flagged and excluded from totals.
          </p>
          <p>
            In <strong>Linked work items</strong>, “is blocked by” means your
            ticket depends on the other ticket. “Relates to” alone says nothing
            about which ticket is waiting.
          </p>
          <div>
            <Heading as="h3" size="small">
              Why can the total look so large?
            </Heading>
          </div>
          <p>
            Trackit adds elapsed time for each ticket, including simultaneous
            waits. If two tickets wait through the same 24 hours, the total is
            48 ticket hours. This measures time in workflow, including nights
            and weekends.
          </p>
          <p>
            The sidebar filters by <strong>current status</strong>. Choose a
            status on the chart to find every ticket that spent time there,
            including tickets that have since moved on.
          </p>
          <p>
            In <strong>Filters</strong>, use{" "}
            <strong>Over 24h in one visit</strong> to find tickets that spent
            more than a day continuously in any selected status. Two separate QA
            visits of 15 and 12 hours do not qualify.
          </p>
        </div>
      </section>
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          Time in status
        </Heading>
        <div className="guide-copy">
          <p>
            A visit runs from entry to exit. An open visit runs to the snapshot
            time. Overview totals pause during completed statuses and resume if
            the ticket reopens.
          </p>
          <p>
            In ticket details, <strong>Lead time</strong> starts at creation.
            <strong> Cycle time</strong> starts at the first active status. Both
            run through final completion or the snapshot for open tickets. They
            include waiting time and any time between completion and reopening.
          </p>
          <p>
            In the table, <strong>Time in status</strong> shows the current
            visit. <strong>Breakdown</strong> combines repeated visits. Two QA
            visits of 90 and 45 minutes add up to <strong>2h 15m</strong> in QA.
          </p>
        </div>
        <div className="guide-result mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>Weekend example</strong>
            <DisplayMenu
              label="Example time unit"
              icon={ClockIcon}
              value={unit}
              options={timeUnits.map((value) => ({ value, label: value }))}
              onChange={choose}
            />
          </div>
          <div className="my-2" aria-live="polite">
            <MetricText size="large">{duration(weekendMs, unit)}</MetricText>
          </div>
          <p>
            Friday at 4 PM to Monday at 9 AM with no clock change. Try different
            units here without changing your workspace settings.
          </p>
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">
          A day is 24 hours, a week is 7 days and a month is 30 days. Auto
          selects a unit for each duration. Precise shows whole days, hours and
          minutes, so 53 hours appears as 2d and 5h.
        </p>
      </section>
    </div>
  );
};
