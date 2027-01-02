import Heading from "@atlaskit/heading";
import { ShieldIcon } from "@/lib/icons";

export const ModelGuide = () => {
  return (
    <div className="guide-grid">
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          What does the model do?
        </Heading>
        <div className="guide-copy">
          <p>
            <strong>Potion Base 8M</strong> runs on your device through
            Model2Vec. It turns text into a list of numbers called an{" "}
            <strong>embedding</strong>. Sentences with similar meanings often
            have similar numbers.
          </p>
          <div className="guide-result">
            <strong>“Customer details vanish as soon as I reload.”</strong>
            <p className="mt-1">
              This resembles reports of lost changes. A match appears as{" "}
              <strong>Similar wording</strong> on the cited comment.
            </p>
          </div>
          <p>
            Trackit checks English and Arabic phrases first. When the rules
            leave room for interpretation, it can send an English request or
            possible failure of at least four words to the local model.
          </p>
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
      </section>
      <section className="panel guide-card">
        <Heading as="h2" size="medium">
          The concepts behind Trackit
        </Heading>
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
              Using software to interpret text. Trackit uses language rules and
              embeddings to recognize what people are asking or reporting.
            </dd>
          </div>
          <div>
            <dt>Deterministic rules</dt>
            <dd>
              The rules are written in Rust. They combine timing, corrections
              and linked evidence in a fixed order. The same snapshot and engine
              version give the same result.
            </dd>
          </div>
          <div>
            <dt>Generative AI and large language models (LLMs)</dt>
            <dd>
              Local AI is off by default. Select Enable local AI in Jira
              settings to show User stories and Story review. Open Story review
              on a ticket to compare a subtask with its parent, anticipate QA
              questions and draft acceptance criteria. Choose a local Ollama
              chat model and select Review subtask. Check the cited text before
              copying a suggestion. Pending reasons and KPI scores use
              independent rules.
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
            history, comments and linked issue details.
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
            <dt>Analysis</dt>
            <dd>
              Rust and the embedded model process comments locally. Story review
              sends the two drafts and any included context to Ollama on this PC
              when you run it. Trackit saves your model selection. It does not
              save generated drafts, train on your comments or write to Jira.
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
              account. Quoted text and code remain readable. Trackit does not
              fetch attachments or follow links for analysis.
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
