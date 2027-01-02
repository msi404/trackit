import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import { useLocalAiSetting } from "@/features/onboarding/useLocalAi";
import { ShieldIcon } from "@/lib/icons";

export const ModelGuide = () => {
  const setting = useLocalAiSetting();
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Heading as="h2" size="medium">
            Optional story tools
          </Heading>
          <span role="status">
            <Lozenge
              appearance={setting.data ? "success" : "neutral"}
              maxWidth="100%"
            >
              {setting.isPending
                ? "Checking setting"
                : setting.isError
                  ? "Setting unavailable"
                  : setting.data
                    ? "Local AI on"
                    : "Local AI off"}
            </Lozenge>
          </span>
        </div>
        <div className="guide-copy">
          <p>
            Local AI is off by default. After opening a workspace, select the
            gear in the top bar and check <strong>Enable local AI</strong>.
            Trackit remembers this setting on your device.
          </p>
          <div className="guide-result">
            <strong>Set up a model on Windows</strong>
            <p className="mt-1">
              Start Ollama with a local chat model. For Qwen, run{" "}
              <code>ollama pull qwen3.5:9b</code> in a terminal. Then choose{" "}
              <strong>Refresh model list</strong> in either story tool.
            </p>
          </div>
        </div>
        <dl className="guide-glossary">
          <div>
            <dt>Generate subtasks</dt>
            <dd>
              Open <strong>User stories</strong> in the sidebar. Choose a story,
              check existing subtasks, then select Full story, Frontend, Backend
              or QA. Choose <strong>Generate subtasks</strong> and check each
              draft against the quoted requirement before copying it.
            </dd>
          </div>
          <div>
            <dt>Review a subtask</dt>
            <dd>
              Open a ticket and select <strong>Story review</strong>. Check the
              parent story, edit the draft and choose which context to include.
              Select <strong>Review subtask</strong> to see possible gaps, QA
              checks and a suggested revision.
            </dd>
          </div>
          <div>
            <dt>Turn local AI off</dt>
            <dd>
              Clear the same checkbox in Jira settings. Trackit hides both tools
              and cancels outstanding model requests. If User stories is open,
              you return to Overview.
            </dd>
          </div>
        </dl>
      </section>
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          How Pending analysis works
        </Heading>
        <div className="guide-copy">
          <p>
            Pending review works with local AI off. Trackit checks visible
            comments from all authors, using English and Arabic rules to
            recognize failures, questions, corrections and dependencies.
          </p>
          <p>
            For indirect English wording, the built-in{" "}
            <strong>Potion Base 8M</strong> model compares sentences with
            examples on your device. It runs through Model2Vec without Ollama.
            It represents each sentence as a list of numbers called an
            embedding.
          </p>
          <div className="guide-result">
            <strong>“Customer details vanish as soon as I reload.”</strong>
            <p className="mt-1">
              This resembles reports of lost changes. A match appears as{" "}
              <strong>Similar wording</strong> on the cited comment.
            </p>
          </div>
          <p>
            Trackit uses <strong>cosine similarity</strong> to measure how
            closely embeddings match. It averages the two closest examples in
            each group of bugs, business questions, clarifications and routine
            updates. The best score must reach <strong>0.47</strong> and lead
            the next group by at least <strong>0.11</strong>. A similarity score
            of 0.47 does not mean a 47% chance of a bug.
          </p>
          <p>
            Weak, ambiguous or routine matches add no model suggestion. Sarcasm,
            shorthand and mixed languages can still lead to mistakes.
          </p>
        </div>
        <details className="mt-5">
          <summary className="cursor-pointer font-semibold text-link">
            More about the technology
          </summary>
          <dl className="guide-glossary">
            <div>
              <dt>Process mining</dt>
              <dd>
                Reconstructing the path a ticket took from recorded Jira events.
                This reveals repeated visits and long waits.
              </dd>
            </div>
            <div>
              <dt>Natural language processing (NLP)</dt>
              <dd>
                Using software to interpret text. Trackit uses language rules
                and embeddings to recognize what people are asking or reporting.
              </dd>
            </div>
            <div>
              <dt>Deterministic rules</dt>
              <dd>
                The rules are written in Rust. They combine timing, corrections
                and linked evidence in a fixed order. The same snapshot and
                engine version give the same result.
              </dd>
            </div>
            <div>
              <dt>Generative AI and large language models (LLMs)</dt>
              <dd>
                A language model such as Qwen generates text from the story and
                context you provide. Verify its suggestions against the source.
                These drafts never feed Pending reasons or KPI scores.
              </dd>
            </div>
            <div>
              <dt>Operations research</dt>
              <dd>
                This field uses models to choose among alternatives, such as how
                to allocate QA capacity. Trackit shows past workflow and leaves
                staffing decisions to your team.
              </dd>
            </div>
          </dl>
        </details>
      </section>
    </div>
  );
};

export const PrivacyGuide = () => {
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          What comes from Jira?
        </Heading>
        <div className="guide-copy">
          <p>
            Connect your Jira Cloud site, select a project and optionally an
            active sprint. Trackit reads the tickets in scope, their status
            history, comments and linked issue details. User stories can include
            other assignees in the selected scope. Browsing a team story leaves
            your personal metrics unchanged.
          </p>
          <p>
            A <strong>snapshot</strong> captures the last successful read. While
            connected and visible, Trackit checks Jira when you open a screen or
            ticket and every minute afterward. It reuses saved histories for
            unchanged tickets and recalculates sprint metrics. Turn off
            automatic refresh in Jira settings or choose{" "}
            <strong>Refresh from Jira</strong> for an immediate update.
          </p>
          <p>
            Automatic refresh rechecks saved discussions in this selection every
            15 minutes. Offline snapshots can reflect older permissions. In the
            Comments column, <strong>0</strong> means the read returned no
            visible comments. A dash means the comments were unavailable.
          </p>
          <div className="guide-result flex items-start gap-2">
            <ShieldIcon label="" />
            <p>
              <strong>Read-only access.</strong> Trackit never edits tickets,
              adds comments or changes statuses in Jira.
            </p>
          </div>
        </div>
      </section>
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          What stays on this device?
        </Heading>
        <dl className="guide-glossary">
          <div>
            <dt>Local analysis and drafts</dt>
            <dd>
              Pending analysis runs on this device. When you generate subtasks,
              Trackit sends the story title, requirements, existing subtask keys
              and titles, and selected focus to Ollama on this PC. Story review
              uses the story, your draft and included context. Trackit remembers
              the selected model. Copy any generated drafts you want to keep
              before closing the app.
            </dd>
          </div>
          <div>
            <dt>Profile photos</dt>
            <dd>
              Trackit requests public thumbnails from Atlassian or Gravatar
              without Jira credentials and saves them with the encrypted
              snapshot. Initials appear when a photo is unavailable.
            </dd>
          </div>
          <div>
            <dt>Snapshots</dt>
            <dd>
              The Windows app encrypts saved ticket data for your Windows
              account, including saved KPI inputs and return exclusions.
              Attachment previews are for viewing. Trackit sends only text to
              the local story model.
            </dd>
          </div>
          <div>
            <dt>Jira credentials</dt>
            <dd>
              Enter your email and API token in the Windows prompt. The token
              lasts for this session unless you choose to remember it. Windows
              Credential Manager then saves it for your account on this device.
            </dd>
          </div>
          <div>
            <dt>Remove saved data</dt>
            <dd>
              Open Jira settings, choose{" "}
              <strong>Disconnect and remove local data</strong>, then confirm.
              This clears saved snapshots and the Jira connection. Revoke the
              token separately in Atlassian.
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
};
