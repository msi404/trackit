import Button from "@atlaskit/button/default/button";
import Checkbox from "@atlaskit/checkbox";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import Tabs, { Tab, TabList, TabPanel } from "@atlaskit/tabs";
import TextArea from "@atlaskit/textarea";
import { useState } from "react";
import type { Review, StoryInput } from "@/services/story";

const colors = {
  Aligned: "success",
  Conflict: "danger",
  Gap: "warning",
  Clarify: "information",
} as const;

const section = (title: string, items: string[]) =>
  [title, ...items.map((item) => `• ${item}`)].join("\n");

export const draftText = (review: Review) =>
  [
    review.title,
    review.description,
    section("Proposed acceptance criteria", review.criteria),
    section("Questions to confirm", review.questions),
    section("QA scenarios", review.tests),
  ].join("\n\n");

export const ReviewResults = ({
  review,
  evidence,
  draft,
  change,
}: {
  review: Review;
  evidence: StoryInput["sources"];
  draft: string;
  change: (value: string) => void;
}) => {
  const [selected, show] = useState(0);
  const source = evidence[selected];
  return (
    <div className="review-results">
      <aside className="review-side" aria-label="Source text">
        <div className="flex flex-wrap gap-1">
          <Button isSelected={selected === 0} onClick={() => show(0)}>
            Story
          </Button>
          <Button isSelected={selected === 1} onClick={() => show(1)}>
            Subtask
          </Button>
        </div>
        <div aria-live="polite" key={selected}>
          <h3 className="mb-2 mt-5 text-sm font-semibold">{source.label}</h3>
          <p className="whitespace-pre-wrap [unicode-bidi:plaintext]">
            {source.text}
          </p>
        </div>
      </aside>
      <div className="review-main">
        <Tabs id="story-review-results">
          <TabList>
            <Tab>Story alignment</Tab>
            <Tab>QA checklist</Tab>
            <Tab>Suggested draft</Tab>
          </TabList>
          <TabPanel>
            <div className="w-full py-4">
              <p className="text-sm text-muted-foreground">
                Select a source below a finding to check the original wording.
              </p>
              {review.findings.map((finding) => (
                <section
                  key={finding.kind + finding.detail}
                  className="review-finding"
                >
                  <div>
                    <Lozenge appearance={colors[finding.kind]}>
                      {finding.kind}
                    </Lozenge>
                  </div>
                  <div className="min-w-0">
                    <p dir="auto">{finding.detail}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {Array.from(new Set(finding.sources)).map((id) => {
                        const item = evidence[id - 1];
                        return (
                          item && (
                            <Button
                              key={id}
                              spacing="compact"
                              appearance="subtle"
                              isSelected={selected === id - 1}
                              onClick={() => show(id - 1)}
                            >
                              {item.label}
                            </Button>
                          )
                        );
                      })}
                    </div>
                  </div>
                </section>
              ))}
            </div>
          </TabPanel>
          <TabPanel>
            <div className="grid w-full gap-3 py-5">
              {!!review.questions.length && (
                <Heading size="small" as="h3">
                  Questions to resolve
                </Heading>
              )}
              {review.questions.map((q) => (
                <Checkbox key={q} label={<bdi>{q}</bdi>} />
              ))}
              <Heading size="small" as="h3">
                Scenarios to test
              </Heading>
              {review.tests.map((t) => (
                <Checkbox key={t} label={<bdi>{t}</bdi>} />
              ))}
              <p className="text-xs text-muted-foreground">
                Checks last for this review only.
              </p>
            </div>
          </TabPanel>
          <TabPanel>
            <div className="w-full py-4">
              <TextArea
                aria-label="Suggested draft text"
                value={draft}
                onChange={(e) => change(e.currentTarget.value)}
                minimumRows={16}
                resize="vertical"
                dir="auto"
              />
            </div>
          </TabPanel>
        </Tabs>
      </div>
    </div>
  );
};
