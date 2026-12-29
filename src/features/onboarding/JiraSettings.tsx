import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Button from "@atlaskit/button/default/button";
import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import Heading from "@atlaskit/heading";
import { Label } from "@atlaskit/form";
import Checkbox from "@atlaskit/checkbox";
import SectionMessage from "@atlaskit/section-message";
import Textfield from "@atlaskit/textfield";
import Select from "@atlaskit/select";
import Lozenge from "@atlaskit/lozenge";
import {
  ArrowRightIcon,
  BranchIcon,
  ExternalLinkIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
} from "@/lib/icons";
import { Feedback } from "./Feedback";
import GithubSettings from "@/features/github/GithubSettings";
import {
  projects,
  sprints,
  openTokenPage,
  errorMessage,
} from "@/services/workspace";
import type { Step, WorkspaceController } from "./useWorkspace";

type Props = { controller: WorkspaceController };
const labels: Record<Step, string> = {
  connect: "Connect Jira Cloud",
  choose: "Choose what to track",
  manage: "Jira connection",
  github: "GitHub connection",
  remove: "Remove this workspace?",
};

function SignIn({ controller: c }: Props) {
  const [site, setSite] = useState(c.data?.site ?? "");
  const [remember, setRemember] = useState(true);
  const [failed, setFailed] = useState(false);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void c.connect(site.trim(), remember);
      }}
    >
      <div>
        <Label htmlFor="jira-site">Jira site</Label>
        <Textfield
          id="jira-site"
          placeholder="your-team.atlassian.net"
          autoComplete="off"
          required
          maxLength={100}
          value={site}
          isDisabled={!!c.activity}
          onChange={(event) => setSite(event.currentTarget.value)}
        />
      </div>
      <SectionMessage title="Read-only API token">
        <ol className="mb-3 list-decimal space-y-2 pl-4">
          <li>
            In Atlassian, select <b>Create API token with scopes</b> and choose
            Jira.
          </li>
          <li>
            Add only <code>read:jira-user</code> and <code>read:jira-work</code>
            . Copy the token.
          </li>
          <li>
            Use your Atlassian email as the user name in the Windows prompt.
            Paste the token in the password field.
          </li>
        </ol>
        <Button
          type="button"
          appearance="subtle"
          iconAfter={ExternalLinkIcon}
          onClick={() => openTokenPage().catch(() => setFailed(true))}
        >
          Open Atlassian API tokens
        </Button>
        {failed && (
          <p className="break-all">
            https://id.atlassian.com/manage-profile/security/api-tokens
          </p>
        )}
      </SectionMessage>
      <Checkbox
        id="remember-jira"
        label="Remember this connection in Windows Credential Manager"
        isDisabled={!!c.activity}
        isChecked={remember}
        onChange={(event) => setRemember(event.target.checked)}
      />
      <Button
        appearance="primary"
        shouldFitContainer
        iconAfter={ArrowRightIcon}
        type="submit"
        isDisabled={!!c.activity || !site.trim()}
      >
        Continue with Windows
      </Button>
    </form>
  );
}

function ScopePicker({ controller: c }: Props) {
  const [id, setId] = useState(c.current?.scope.project.id ?? "");
  const [sprintId, setSprintId] = useState("select");
  const available = useQuery({
    queryKey: ["jira", "projects"],
    queryFn: projects,
    retry: false,
  });
  const project = available.data?.find((p) => p.id === id);
  const active = useQuery({
    queryKey: ["jira", "sprints", id],
    queryFn: () => sprints(id),
    enabled: !!project,
    retry: false,
  });
  const sprint = active.data?.find((s) => String(s.id) === sprintId) ?? null;

  const failed = available.error || active.error;
  const projectOptions =
    available.data?.map((p) => ({
      label: p.name + " (" + p.key + ")",
      value: p.id,
    })) ?? [];
  const sprintOptions = [
    ...(active.data ?? []).map((s) => ({ label: s.name, value: String(s.id) })),
    { label: "Entire project · all my tickets", value: "" },
  ];
  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="jira-project">Project</Label>
        <Select
          inputId="jira-project"
          shouldPreventEscapePropagation
          placeholder={
            available.isPending ? "Reading projects…" : "Select a project"
          }
          isDisabled={available.isPending || !!c.activity}
          isLoading={available.isPending}
          options={projectOptions}
          value={projectOptions.find((p) => p.value === id) ?? null}
          menuPlacement="auto"
          maxMenuHeight={200}
          onChange={(option) => {
            setId(option?.value ?? "");
            setSprintId("select");
          }}
        />
      </div>
      {available.data?.length === 0 && (
        <p className="text-muted-foreground">
          Your account has no visible projects.
        </p>
      )}
      {project && (
        <div>
          <Label htmlFor="jira-sprint">Active sprint</Label>
          <Select
            inputId="jira-sprint"
            shouldPreventEscapePropagation
            placeholder={
              active.isPending
                ? "Reading sprints…"
                : "Select a sprint or the entire project"
            }
            options={sprintOptions}
            isLoading={active.isPending}
            isDisabled={active.isPending || !!c.activity}
            menuPlacement="auto"
            maxMenuHeight={180}
            value={sprintOptions.find((s) => s.value === sprintId) ?? null}
            onChange={(option) => setSprintId(option?.value ?? "select")}
          />
        </div>
      )}
      {failed && (
        <div role="alert">
          <SectionMessage appearance="error">
            {errorMessage(failed)}{" "}
            <Button
              appearance="subtle"
              spacing="compact"
              onClick={() =>
                available.error ? available.refetch() : active.refetch()
              }
            >
              Retry
            </Button>
          </SectionMessage>
        </div>
      )}
      {project && active.data?.length === 0 && (
        <p className="text-muted-foreground">
          No active sprint with tickets assigned to you was found. You can still
          track the project.
        </p>
      )}
      <p className="text-muted-foreground">
        Only issues assigned to you are included. Loading an entire project can
        take longer.
      </p>
      <Button
        shouldFitContainer
        appearance="primary"
        iconAfter={ArrowRightIcon}
        isDisabled={
          !project ||
          active.isPending ||
          !!c.activity ||
          (!!sprintId && !sprint)
        }
        onClick={() => project && c.sync({ project, sprint })}
      >
        Load my tickets
      </Button>
    </div>
  );
}

function SettingsContent({ controller: c, step }: Props & { step: Step }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Lozenge appearance="success" iconBefore={ShieldIcon}>
          Read-only
        </Lozenge>
        {c.data?.site && <span className="truncate">{c.data.site}</span>}
      </div>
      {step === "connect" && <SignIn controller={c} />}
      {step === "choose" && <ScopePicker controller={c} />}
      {step === "manage" && (
        <>
          <p>
            Trackit saves Jira snapshots for this Windows user.
            Automatic refresh checks Jira when you open a screen or ticket
            and every minute while Trackit is visible.
          </p>
          <Checkbox
            id="auto-refresh"
            label="Refresh automatically from Jira"
            isChecked={c.refresh.automatic}
            onChange={(event) => c.refresh.setAutomatic(event.target.checked)}
          />
          <div className="space-y-3">
            {c.data?.connected && (
              <Button
                appearance="primary"
                iconBefore={SettingsIcon}
                shouldFitContainer
                isDisabled={!!c.activity}
                onClick={() => c.show("choose")}
              >
                Choose project or sprint
              </Button>
            )}
            <Button
              shouldFitContainer
              iconBefore={RefreshIcon}
              isDisabled={!!c.activity}
              onClick={() => c.show("connect")}
            >
              {c.data?.connected ? "Change Jira sign-in" : "Connect for refresh"}
            </Button>
            {c.current && (
              <Button
                shouldFitContainer
                iconBefore={BranchIcon}
                isDisabled={!!c.activity}
                onClick={() => c.show("github")}
              >
                GitHub integration
              </Button>
            )}
          </div>
        </>
      )}
      {step === "remove" ? (
        <>
          <p>
            This removes both saved connections, the GitHub repository
            selection and all Trackit snapshots for this Windows user. Your
            Jira tickets and GitHub repositories stay unchanged.
          </p>
          <div className="flex justify-end gap-3">
            <Button isDisabled={!!c.activity} onClick={() => c.show("manage")}>
              Cancel
            </Button>
            <Button
              isDisabled={!!c.activity}
              appearance="danger"
              onClick={c.disconnect}
            >
              Remove local data
            </Button>
          </div>
        </>
      ) : (
        (c.current || c.data?.connected || step === "choose") && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {step === "choose" && (
              <Button
                appearance="subtle"
                isDisabled={!!c.activity}
                onClick={() => c.show("connect")}
              >
                Use another account
              </Button>
            )}
            {(c.current || c.data?.connected) && (
              <Button
                appearance="subtle"
                isDisabled={!!c.activity}
                onClick={() => c.show("remove")}
              >
                <span className="text-danger">
                  Disconnect and remove local data
                </span>
              </Button>
            )}
          </div>
        )
      )}
      <Feedback controller={c} />
      {step === "connect" && (
        <p className="text-[13px] text-muted-foreground">
          Never enter your account password. Ticket snapshots are encrypted for
          your Windows account. Changing Jira accounts replaces your local
          workspace and removes its GitHub connection.
        </p>
      )}
    </div>
  );
}

export default function JiraSettings({ controller: c }: Props) {
  if (c.data?.sample) return null;
  const step = c.step ?? (c.data?.connected ? "choose" : "connect");
  if (step === "github") {
    return (
      <GithubSettings
        back={() => c.show("manage")}
        close={() => c.show(null)}
        trigger={c.settingsTrigger}
      />
    );
  }
  if (!c.current)
    return (
      <main className="mx-auto w-full max-w-[580px] px-5 py-10">
        <section className="panel space-y-4 p-7">
          <Heading size="large" as="h1">
            {labels[step]}
          </Heading>
          <SettingsContent controller={c} step={step} />
        </section>
      </main>
    );
  return (
    <ModalDialog
      width="medium"
      shouldReturnFocus={c.settingsTrigger}
      onClose={c.activity ? undefined : () => c.show(null)}
      shouldCloseOnOverlayClick={!c.activity}
      shouldCloseOnEscapePress={!c.activity}
    >
      <ModalHeader
        hasCloseButton={!c.activity}
        closeButtonLabel="Close settings"
      >
        <ModalTitle appearance={step === "remove" ? "danger" : undefined}>
          {labels[step]}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        <SettingsContent controller={c} step={step} />
      </ModalBody>
    </ModalDialog>
  );
}
