import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import type { Draft } from "@/services/planning";
import { draftSections } from "./drafts";

// The model can also return a single sentence without explicit step labels.
const Scenario = ({ text }: { text: string }) => {
  const parts = /^(Action:)\s+(.+?)\s+((?:Expected )?Result:)\s+(.+)$/is.exec(
    text,
  );
  if (!parts) return <>{text}</>;
  return (
    <>
      <strong>{parts[1]}</strong> {parts[2]}
      <br />
      <strong>{parts[3]}</strong> {parts[4]}
    </>
  );
};

export const DraftDocument = ({
  task,
  parent,
  copyTitle,
}: {
  task: Draft;
  parent: string;
  copyTitle: () => void;
}) => (
  <article className="draft-document" aria-labelledby="planned-title">
    <header>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-xs text-muted-foreground">
          Parent story · <bdi>{parent}</bdi>
        </span>
        <Button appearance="subtle" spacing="compact" onClick={copyTitle}>
          Copy title
        </Button>
      </div>
      <Heading as="h3" size="medium" id="planned-title">
        <bdi>{task.title}</bdi>
      </Heading>
    </header>
    <div className="source-quote">
      <strong>Story requirement</strong>
      <p dir="auto">{task.source}</p>
    </div>
    <section>
      <Heading as="h4" size="small">
        Objective
      </Heading>
      <p dir="auto">{task.objective}</p>
    </section>
    {draftSections.map(([key, title]) => {
      const items = task[key];
      if (!items.length) return null;
      const List = key === "tests" ? "ol" : "ul";
      return (
        <section key={key}>
          <Heading as="h4" size="small">
            {title}
          </Heading>
          <List>
            {items.map((text) => (
              <li key={text} dir="auto">
                {key === "tests" ? <Scenario text={text} /> : text}
              </li>
            ))}
          </List>
        </section>
      );
    })}
  </article>
);
