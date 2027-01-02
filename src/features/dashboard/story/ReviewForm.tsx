import Button from "@atlaskit/button/default/button";
import Checkbox from "@atlaskit/checkbox";
import { Label } from "@atlaskit/form";
import { ModalBody, ModalFooter } from "@atlaskit/modal-dialog";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import TextArea from "@atlaskit/textarea";
import { DecisionIcon, ShieldIcon, StoryIcon, SubtasksIcon } from "@/lib/icons";
import type { StoryContext } from "@/services/story";
import { errorMessage } from "@/services/workspace";
import { ModelNotice, ModelPicker } from "./ModelPicker";
import { draftText, ReviewResults } from "./ReviewResults";
import { type useLocalModels, useStoryReview } from "./useStoryReview";

export const ReviewForm = ({
  initial,
  models,
  close,
}: {
  initial: StoryContext;
  models: ReturnType<typeof useLocalModels>;
  close: () => void;
}) => {
  const editor = useStoryReview(initial, models.data?.map((m) => m.name) ?? []);
  const { story, task, result, model } = editor;
  const pending = result.isPending;
  const review = result.data;
  const blocked =
    pending ||
    !story.trim() ||
    !task.trim() ||
    !model ||
    models.isFetching ||
    !!models.error;
  return (
    <>
      <ModalBody key={review ? "results" : "inputs"}>
        {review ? (
          <ReviewResults
            review={review}
            evidence={editor.evidence}
            draft={editor.draft ?? draftText(review)}
            change={editor.setDraft}
          />
        ) : (
          <div className="review-inputs">
            <div className="review-lede">
              <strong>Check your subtask against the story</strong>
              <p>
                Compare scope, spot missing requirements and prepare questions
                for QA.
              </p>
            </div>
            {result.error && (
              <SectionMessage appearance="error" title="Review unavailable">
                {errorMessage(result.error)}
              </SectionMessage>
            )}
            {!!initial.warnings.length && (
              <div className="review-notice">{initial.warnings.join(" ")}</div>
            )}
            <div className="review-board">
              <section className="review-field">
                <div className="review-field-head">
                  <span className="story-glyph">
                    <StoryIcon label="" />
                  </span>
                  <Label htmlFor="story-review-parent">
                    Story and acceptance criteria
                  </Label>
                </div>
                <TextArea
                  id="story-review-parent"
                  appearance="none"
                  minimumRows={8}
                  resize="none"
                  spellCheck={false}
                  dir="auto"
                  isReadOnly={pending}
                  value={story}
                  onChange={(e) => editor.setStory(e.currentTarget.value)}
                  placeholder="Paste the story, expected behavior and acceptance criteria."
                />
              </section>
              <section className="review-field">
                <div className="review-field-head">
                  <span className="text-link">
                    <SubtasksIcon label="" />
                  </span>
                  <Label htmlFor="story-review-task">Subtask draft</Label>
                </div>
                <TextArea
                  id="story-review-task"
                  appearance="none"
                  minimumRows={8}
                  resize="none"
                  spellCheck={false}
                  dir="auto"
                  isReadOnly={pending}
                  value={task}
                  onChange={(e) => editor.setTask(e.currentTarget.value)}
                  placeholder="Describe your planned changes and how QA should verify them."
                />
              </section>
            </div>
            {!!initial.sources.length && (
              <div>
                <Checkbox
                  label={`Include related context (${initial.sources.length})`}
                  isChecked={editor.include}
                  isDisabled={pending}
                  onChange={(e) => editor.setInclude(e.target.checked)}
                />
                <details className="ml-6 text-sm">
                  <summary className="cursor-pointer text-link">
                    Inspect comments, related work and past questions
                  </summary>
                  {initial.sources.map((item) => (
                    <div
                      key={item.label}
                      className="border-b py-3 [overflow-wrap:anywhere]"
                    >
                      <strong>{item.label}</strong>
                      <p dir="auto" className="mt-1 whitespace-pre-wrap">
                        {item.text}
                      </p>
                    </div>
                  ))}
                </details>
              </div>
            )}
            <ModelNotice models={models} />
            <div
              className="flex items-center gap-2 text-xs text-muted-foreground"
              role="status"
            >
              {pending ? (
                <>
                  <Spinner size="small" />
                  Comparing the draft with the story on this PC…
                </>
              ) : (
                <>
                  <ShieldIcon label="" size="small" />
                  Local review · Text only · No changes to Jira or KPIs
                </>
              )}
            </div>
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <div className="review-footer">
          {review ? (
            <span role="status" className="text-sm text-muted-foreground">
              {editor.copy || result.variables?.model}
            </span>
          ) : (
            <ModelPicker
              models={models}
              model={model}
              choose={editor.choose}
              disabled={pending}
            />
          )}
          <div className="flex gap-2">
            {review ? (
              <>
                <Button onClick={() => result.reset()}>Edit inputs</Button>
                <Button
                  appearance="primary"
                  onClick={() =>
                    void editor.copyDraft(editor.draft ?? draftText(review))
                  }
                >
                  Copy draft
                </Button>
              </>
            ) : (
              <>
                <Button appearance="subtle" onClick={close}>
                  Close
                </Button>
                <Button
                  iconBefore={DecisionIcon}
                  appearance="primary"
                  isDisabled={blocked}
                  onClick={editor.run}
                >
                  {pending ? "Reviewing…" : "Review subtask"}
                </Button>
              </>
            )}
          </div>
        </div>
      </ModalFooter>
    </>
  );
};
