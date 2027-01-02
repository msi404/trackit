import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import { useState } from "react";

const ReturnExample = () => {
  const [excluded, setExcluded] = useState(false);
  return (
    <section className="panel guide-card" aria-labelledby="return-example">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading id="return-example" as="h2" size="medium">
          One ticket, two returns
        </Heading>
        <Lozenge appearance="discovery">Practice only</Lozenge>
      </div>
      <p className="mt-2">
        This example changes only the counts below. Your sprint score and Jira
        data stay untouched.
      </p>
      <div className="divide-y">
        <div className="space-y-2 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <strong>In QA → Pending</strong>
            <Lozenge appearance="danger">Bug</Lozenge>
          </div>
          <p className="text-muted-foreground">
            QA found that saving the form lost an address. This visit counts as
            one QA return.
          </p>
        </div>
        <div className="space-y-2 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <strong>Progress review → Pending</strong>
            <Lozenge appearance="accent-purple" maxWidth="100%">
              Dependency blocker
            </Lozenge>
            {excluded && <Lozenge>Excluded by you</Lozenge>}
          </div>
          <p className="text-muted-foreground">
            Later, the reviewer paused work while another team deployed an API.
            If your team agrees this return should be excluded, try removing
            just this visit.
          </p>
          <Button appearance="primary" onClick={() => setExcluded(!excluded)}>
            {excluded ? "Restore to Quality" : "Exclude from Quality"}
          </Button>
        </div>
      </div>
      <div className="guide-result" role="status" aria-atomic="true">
        <strong>
          {excluded ? "0 code review returns" : "1 code review return"} · 1 QA
          return
        </strong>
        <p className="mt-1">
          {excluded
            ? "The dependency blocker stays visible as excluded. The QA return still counts."
            : "Both transitions count. The suggested reasons alone leave the counts unchanged."}
        </p>
      </div>
    </section>
  );
};

export const KpiGuide = () => (
  <div className="guide-grid">
    <section className="panel guide-card">
      <Heading as="h2" size="medium">
        Which returns affect Quality?
      </Heading>
      <p className="mt-2">
        KPI Center uses Jira status changes on your assigned sub-tasks during
        the selected sprint. A business question can count as a return when the
        status change qualifies.
      </p>
      <dl className="guide-glossary">
        <div>
          <dt>Code review</dt>
          <dd>Progress review → In development or Pending</dd>
        </div>
        <div>
          <dt>QA</dt>
          <dd>Ready for QA, In QA or Done → Pending</dd>
        </div>
        <div>
          <dt>Automatic exclusions</dt>
          <dd>
            Moves to To Do, returns outside the sprint and QA returns marked
            Environment in the Jira return reason field stay out of the count.
          </dd>
        </div>
      </dl>
      <div className="mt-6">
        <Heading as="h3" size="small">
          Review a single return
        </Heading>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li>
            In <strong>KPI Center</strong>, open{" "}
            <strong>Jira evidence → Returns</strong> and check the sprint dates.
          </li>
          <li>
            Select the row by ticket, time and transition to open its evidence
            dialog. Check the cited comments and replies.
          </li>
          <li>
            Select <strong>Exclude from Quality</strong> or{" "}
            <strong>Restore to Quality</strong>. Trackit remembers that visit
            across refreshes.
          </li>
        </ol>
      </div>
      <p className="mt-4 text-muted-foreground">
        A manual total takes priority. To resume automatic counting, open{" "}
        <strong>Review inputs</strong> and set the corresponding total to the
        value shown under <strong>After exclusions</strong>.
      </p>
    </section>
    <ReturnExample />
  </div>
);
