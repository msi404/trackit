import Button from "@atlaskit/button/default/button";
import { Fieldset } from "@atlaskit/form";
import { Pressable } from "@atlaskit/primitives/compiled";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import { SparkleIcon, UndoIcon } from "@/lib/icons";
import type { Focus, StoryDetail, StorySummary } from "@/services/planning";
import { DraftDocument } from "./DraftDocument";
import { allText, type DraftSet, focuses, taskText } from "./drafts";
import { ModelNotice, ModelPicker } from "./ModelPicker";
import { StoryContent } from "./StoryContent";
import { StoryWork } from "./StoryWork";
import type { Planner } from "./usePlanner";
import { type useLocalModels, useModelChoice } from "./useStoryReview";

interface BriefProps {
  p: Planner;
  story: StorySummary;
  data: StoryDetail;
  models: ReturnType<typeof useLocalModels>;
}

export const StoryBrief = ({ p, story, data, models }: BriefProps) => {
  const empty = !p.requirements.trim();
  return (
    <div className="story-content story-scroll story-reading">
      {data.partial || data.existing === null ? (
        <SectionMessage appearance="warning">
          Some fields or existing subtasks are unavailable. Check the
          requirements before generating.
        </SectionMessage>
      ) : null}
      <StoryContent data={data} issue={story.key} />
      {empty && (
        <SectionMessage appearance="warning">
          Add requirements to the story in Jira and refresh stories before
          generating.
        </SectionMessage>
      )}
      <StoryWork data={data} issue={story.key} />
      <div className="generation-dock">
        {models.isPending ? (
          <Spinner size="small" label="Loading local models" />
        ) : (
          <GenerationBar p={p} story={story} data={data} models={models} />
        )}
      </div>
    </div>
  );
};

const GenerationBar = ({ p, story, data, models }: BriefProps) => {
  const { model, choose } = useModelChoice(
    models.data?.map((m) => m.name) ?? [],
  );
  const { state, update } = p;
  return (
    <section
      className="generation-bar"
      aria-label="AI subtask planner"
      aria-busy={p.pending}
    >
      <ModelNotice models={models} />
      {state.error && (
        <SectionMessage appearance="error">{state.error}</SectionMessage>
      )}
      <div className="generation-tools">
        <div className="generation-model">
          <span className="generation-spark">Local AI</span>
          <ModelPicker
            models={models}
            model={model}
            choose={choose}
            disabled={p.pending}
          />
        </div>
        <div className="generation-status" role="status">
          {p.pending ? (
            <>
              <Spinner size="small" /> Generating drafts for {p.generating}...
            </>
          ) : (
            "Read-only drafts · Jira stays read-only"
          )}
        </div>
      </div>
      <p className="plan-template">
        Title&nbsp;· Parent&nbsp;story&nbsp;· Objective&nbsp;· Scope&nbsp;·
        Acceptance&nbsp;criteria&nbsp;· QA&nbsp;scenarios&nbsp;·
        Dependencies&nbsp;· Questions&nbsp;to&nbsp;confirm
      </p>
      <div className="generation-main">
        <Fieldset legend={<span className="sr-only">Subtask focus</span>}>
          <div className="focus-options">
            {(Object.keys(focuses) as Focus[]).map((focus) => (
              <Button
                key={focus}
                appearance="subtle"
                isSelected={state.focus === focus}
                aria-pressed={state.focus === focus}
                isDisabled={p.generating === story.key}
                onClick={() => update({ focus })}
              >
                {focuses[focus]}
              </Button>
            ))}
          </div>
        </Fieldset>
        <Button
          appearance="primary"
          iconBefore={SparkleIcon}
          isDisabled={
            p.pending ||
            p.refreshing ||
            !p.requirements.trim() ||
            !model ||
            models.isFetching ||
            !!models.error
          }
          onClick={() => void p.run(story, data, model)}
        >
          {state.output ? "Regenerate subtasks" : "Generate subtasks"}
        </Button>
      </div>
    </section>
  );
};

export const PlanPreview = ({
  p,
  output,
}: {
  p: Planner;
  output: DraftSet;
}) => {
  const { state, update } = p;
  const task = output.tasks[state.index];
  return (
    <>
      <div className="story-content story-scroll">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>
            {focuses[output.focus]} · {output.tasks.length}{" "}
            {output.tasks.length === 1 ? "draft" : "drafts"}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {output.model}
            </span>
          </strong>
          {state.previous && (
            <Button
              iconBefore={UndoIcon}
              appearance="subtle"
              spacing="compact"
              onClick={() =>
                update({ output: state.previous, previous: output, index: 0 })
              }
            >
              Restore previous version
            </Button>
          )}
        </div>
        {p.detail.data && output.requirements !== p.requirements && (
          <SectionMessage appearance="warning">
            These drafts use earlier requirements. Check Story details before
            copying.
          </SectionMessage>
        )}
        {output.questions.length > 0 && (
          <SectionMessage title="Questions to confirm">
            {output.questions.map((text) => (
              <p key={text} dir="auto">
                {text}
              </p>
            ))}
          </SectionMessage>
        )}
        {task && (
          <>
            <Fieldset legend={<span className="sr-only">Choose draft</span>}>
              <div className="draft-selector">
                {output.tasks.map((item, i) => (
                  <Pressable
                    key={item.title}
                    aria-pressed={state.index === i}
                    onClick={() => update({ index: i })}
                  >
                    <span>{i + 1}</span>
                    <bdi>{item.title}</bdi>
                  </Pressable>
                ))}
              </div>
            </Fieldset>
            <DraftDocument
              task={task}
              parent={output.parent}
              copyTitle={() => void p.copy(task.title, "Title copied")}
            />
          </>
        )}
      </div>
      <div className="plan-actions">
        <span role="status" className="text-xs text-muted-foreground">
          {p.copied ||
            "Drafts stay in this session. Copy them before disconnecting or closing Trackit."}
        </span>
        <div className="flex gap-2">
          {task ? (
            <>
              <Button
                onClick={() =>
                  void p.copy(allText(output), "All drafts copied")
                }
              >
                Copy all
              </Button>
              <Button
                appearance="primary"
                onClick={() =>
                  void p.copy(
                    taskText(task, output.parent),
                    "Description copied",
                  )
                }
              >
                Copy description
              </Button>
            </>
          ) : (
            <Button onClick={() => update({ view: "story" })}>
              Change focus
            </Button>
          )}
        </div>
      </div>
    </>
  );
};
