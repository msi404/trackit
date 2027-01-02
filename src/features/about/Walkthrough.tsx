import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import Select from "@atlaskit/select";
import { useState } from "react";
import {
  ClockIcon,
  CommentIcon,
  DataFlowIcon,
  ScorecardIcon,
  WorkItemsIcon,
} from "@/lib/icons";
import examples from "./examples.json";

const steps = [
  {
    icon: WorkItemsIcon,
    title: "Start with Overview",
    text: "Choose a project or sprint to see your assigned tickets. Use the Scope chart to check what entered the sprint late. Open All tickets for the list without charts.",
  },
  {
    icon: ClockIcon,
    title: "Compare elapsed and logged time",
    text: "Open a ticket to compare Lead time and Cycle time. Both include nights and weekends. Worklog shows the time you recorded in Jira.",
  },
  {
    icon: DataFlowIcon,
    title: "Follow linked work",
    text: "Use Node view to trace dependencies. Open a ticket to inspect its history, comments and linked work items.",
  },
  {
    icon: CommentIcon,
    title: "Investigate a pause",
    text: "Expand a row in Pending review. Compare the cited comments with later replies to see why the ticket moved and what happened next.",
  },
  {
    icon: ScorecardIcon,
    title: "Check the sprint score",
    text: "Open KPI Center and select Returns under Jira evidence. Each row opens the evidence for one transition, even when a ticket appears more than once.",
  },
];

const choices = examples.map(({ label }, value) => ({ label, value }));

const Example = () => {
  const [selected, choose] = useState(0);
  const item = examples[selected];
  const cited = item.comments.filter((note) => note.cited).length;
  return (
    <section className="panel guide-card" aria-labelledby="example-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading id="example-title" as="h2" size="medium">
          Try a Pending review
        </Heading>
        <Lozenge appearance="discovery">
          Sample {selected + 1} of {examples.length}
        </Lozenge>
      </div>
      <p className="mt-2 text-muted-foreground">
        Choose a fictional discussion to see which comments support the
        suggested reason.
      </p>
      <div className="mt-4 mb-1">
        <Select
          inputId="guide-example"
          aria-label="Example scenario"
          isSearchable={false}
          options={choices}
          value={choices[selected]}
          onChange={(choice) => choose(choice?.value ?? 0)}
          menuPlacement="auto"
          maxMenuHeight={260}
        />
      </div>
      <div aria-live="polite" aria-atomic="true">
        <ol aria-label="Example discussion" className="divide-y">
          {item.comments.map((note) => (
            <li key={JSON.stringify([note.author, note.text])} className="py-3">
              <div className="mb-1 flex items-center gap-2">
                <strong>{note.author}</strong>
                {note.cited && (
                  <Lozenge appearance="information">Cited</Lozenge>
                )}
              </div>
              <p>{note.text}</p>
            </li>
          ))}
        </ol>
        <div className="guide-result mt-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong>{item.reason ?? "No Pending review"}</strong>
            {item.area && <span>· {item.area}</span>}
            <span className="ml-auto text-xs text-muted-foreground">
              {item.reason
                ? `${cited} cited · ${item.comments.length} reviewed`
                : "No comments analyzed"}
            </span>
          </div>
          <p className="mt-1">{item.summary}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span>{item.status}</span>
            <span aria-hidden>·</span>
            <strong>
              {item.method === "Similar wording"
                ? "Built-in model · Similar wording"
                : item.method === "Rules"
                  ? "Explicit rules"
                  : "Model skipped"}
            </strong>
          </div>
        </div>
      </div>
    </section>
  );
};

export const Walkthrough = () => {
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          Find your way around Trackit
        </Heading>
        <p className="mt-2">
          Trackit reads Jira without changing it. You can use every view below
          with local AI turned off.
        </p>
        <ol className="guide-steps mt-6">
          {steps.map(({ icon: Icon, title, text }) => (
            <li key={title} className="relative flex gap-3 pb-5 last:pb-0">
              <span className="guide-icon">
                <Icon label="" />
              </span>
              <div className="pt-1">
                <Heading as="h3" size="small">
                  {title}
                </Heading>
                <p className="mt-1 text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <Example />
    </div>
  );
};
