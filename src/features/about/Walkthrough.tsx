import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import Select from "@atlaskit/select";
import { useState } from "react";
import {
  ClockIcon,
  CommentIcon,
  DataFlowIcon,
  DecisionIcon,
} from "@/lib/icons";
import examples from "./examples.json";

const steps = [
  {
    icon: ClockIcon,
    title: "Rebuild the timeline",
    text: "Trackit reads Jira’s status changes and adds up every visit. A Status badge marks a progress report or QA result at any stage. Only Pending visits get a suggested reason.",
  },
  {
    icon: CommentIcon,
    title: "Read the whole discussion",
    text: "For a ticket with a Pending visit, Trackit checks every visible comment, including yours. Timing helps connect each reply to the right visit.",
  },
  {
    icon: DecisionIcon,
    title: "Look for clear evidence",
    text: "Rules recognize explicit failures, questions, corrections and dependencies in English and Arabic. A clear statement can be enough on its own.",
  },
  {
    icon: DataFlowIcon,
    title: "Compare indirect wording",
    text: "For selected English sentences, a local model looks for similar examples. Trackit combines the evidence and suggests one reason for each visit.",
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
          Try an example
        </Heading>
        <Lozenge appearance="discovery">
          Sample {selected + 1} of {examples.length}
        </Lozenge>
      </div>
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
                ? "Local model · Similar wording"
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
          Does every ticket use AI?
        </Heading>
        <p className="mt-2">
          No. Trackit builds a timeline for each ticket. Only some comments need
          the local model.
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
