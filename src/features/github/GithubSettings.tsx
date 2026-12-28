import { type RefObject, useState } from "react";
import Button from "@atlaskit/button/default/button";
import Checkbox from "@atlaskit/checkbox";
import { Label } from "@atlaskit/form";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import Textfield from "@atlaskit/textfield";
import {
  ArrowLeftIcon,
  BranchIcon,
  ExternalLinkIcon,
  RefreshIcon,
  ShieldIcon,
} from "@/lib/icons";
import { useGithub } from "./useGithub";

type Connection = ReturnType<typeof useGithub>;

function TokenSetup({ connection: c }: { connection: Connection }) {
  return (
    <div className="space-y-4">
      <SectionMessage title="Create a fine-grained personal access token">
        <ol className="list-decimal space-y-1 pl-4">
          <li>Choose your company as the resource owner.</li>
          <li>
            Choose <b>Only select repositories</b> and add your frontend
            repositories.
          </li>
          <li>
            Keep only the default <b>Metadata</b> read access.
          </li>
          <li>
            In Windows, enter your GitHub username and paste the token in the
            password field.
          </li>
        </ol>
        <div className="mt-3">
          <Button
            iconAfter={ExternalLinkIcon}
            isDisabled={!!c.busy}
            onClick={c.openTokenPage}
          >
            Create token on GitHub
          </Button>
        </div>
      </SectionMessage>
      <p className="text-muted-foreground">
        Never enter your GitHub password. Windows Credential Manager stores the
        token when you save your selection.
      </p>
    </div>
  );
}

function RepositoryPicker({ connection: c }: { connection: Connection }) {
  const [filter, setFilter] = useState("");
  const catalog = c.draft!.catalog;
  const visible = catalog.repositories.filter((repo) =>
    repo.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="space-y-3">
      <Heading size="medium" as="h3">
        Choose frontend repositories
      </Heading>
      <p>
        Signed in as <b>@{catalog.login}</b>. Only private organization
        repositories are shown.
      </p>
      {catalog.repositories.length === 0 ? (
        <SectionMessage
          appearance="warning"
          title="No private organization repositories found"
        >
          Check the token’s resource owner and repository access. Your
          organization may need to approve it.
        </SectionMessage>
      ) : (
        <>
          <div>
            <Label htmlFor="github-filter">
              Filter by organization or repository
            </Label>
            <Textfield
              id="github-filter"
              autoComplete="off"
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
            />
          </div>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded border p-3 [overflow-wrap:anywhere]">
            {visible.map(({ id, name }) => (
              <Checkbox
                key={id}
                id={`github-repo-${id}`}
                label={name}
                isDisabled={!!c.busy}
                isChecked={c.ids.includes(id)}
                onChange={(event) =>
                  c.select(
                    event.target.checked
                      ? [...c.ids, id]
                      : c.ids.filter((item) => item !== id),
                  )
                }
              />
            ))}
            {!visible.length && <p>No matching repositories.</p>}
          </div>
          <p role="status" className="text-muted-foreground">
            {c.ids.length} of {catalog.repositories.length} selected
          </p>
          <p>
            Saving replaces the GitHub connection for this workspace. Jira
            tickets and metrics stay unchanged.
          </p>
        </>
      )}
    </div>
  );
}

export default function GithubSettings({
  back,
  close,
  trigger,
}: {
  back: () => void;
  close: () => void;
  trigger?: RefObject<HTMLElement>;
}) {
  const c = useGithub();
  const [mode, setMode] = useState<"view" | "replace" | "remove">("view");
  const busy = !!c.busy;
  const removing = mode === "remove" && !!c.saved;
  const signingIn =
    !c.loading && !c.failed && !c.draft && (!c.saved || mode === "replace");
  const cancel = () => {
    c.cancel();
    setMode("view");
  };
  return (
    <ModalDialog
      width="medium"
      shouldReturnFocus={trigger}
      onClose={busy ? undefined : close}
      shouldCloseOnOverlayClick={!busy}
    >
      <ModalHeader
        hasCloseButton={!busy}
        closeButtonLabel="Close GitHub settings"
      >
        <ModalTitle appearance={removing ? "danger" : undefined}>
          {removing ? "Disconnect GitHub?" : "GitHub connection"}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="space-y-4">
          {c.loading || busy ? (
            <div role="status" className="flex items-center gap-2">
              <Spinner size="small" />
              {c.busy || "Reading saved connection"}
            </div>
          ) : null}
          {c.error && (
            <div role="alert">
              <SectionMessage appearance="error">{c.error}</SectionMessage>
            </div>
          )}
          {c.notice && (
            <div role="status">
              <SectionMessage appearance={c.draft ? "warning" : "success"}>
                {c.notice}
              </SectionMessage>
            </div>
          )}
          {c.failed ? (
            <Button onClick={() => c.retry()}>Retry</Button>
          ) : c.loading ? null : c.draft ? (
            <RepositoryPicker connection={c} />
          ) : removing ? (
            <p>
              This removes the saved GitHub token and repository selection from
              Trackit. Your GitHub repositories and Jira workspace stay
              unchanged.
            </p>
          ) : !c.saved || mode === "replace" ? (
            <>
              <Lozenge appearance="success" iconBefore={ShieldIcon}>
                Read-only
              </Lozenge>
              <p>
                Choose private frontend repositories from GitHub.com for this
                Jira workspace.
              </p>
              <TokenSetup connection={c} />
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Lozenge appearance="success" iconBefore={ShieldIcon}>
                  Saved
                </Lozenge>
                <b>@{c.saved.login}</b>
              </div>
              <Heading size="small" as="h3">
                Frontend repositories
              </Heading>
              <ul className="space-y-2 [overflow-wrap:anywhere]">
                {c.saved.repositories.map((repo) => (
                  <li key={repo.id} className="flex items-center gap-2">
                    <BranchIcon label="" />
                    {repo.name}
                  </li>
                ))}
              </ul>
              <Button
                appearance="primary"
                iconBefore={RefreshIcon}
                isDisabled={busy}
                onClick={() => c.load(false)}
              >
                Refresh and edit repositories
              </Button>
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  isDisabled={busy}
                  onClick={() => {
                    cancel();
                    setMode("replace");
                  }}
                >
                  Change GitHub sign-in
                </Button>
                <Button
                  appearance="subtle"
                  isDisabled={busy}
                  onClick={() => {
                    cancel();
                    setMode("remove");
                  }}
                >
                  <span className="text-danger">Disconnect GitHub</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        {c.draft || removing || (mode === "replace" && c.saved) ? (
          <Button isDisabled={busy} onClick={cancel}>
            Cancel
          </Button>
        ) : (
          <Button
            appearance="subtle"
            iconBefore={ArrowLeftIcon}
            isDisabled={busy}
            onClick={back}
          >
            Jira settings
          </Button>
        )}
        {signingIn && (
          <Button
            appearance="primary"
            isDisabled={busy}
            onClick={() => c.load(true)}
          >
            Continue with Windows
          </Button>
        )}
        {c.draft && (
          <Button
            appearance="primary"
            isDisabled={busy || !c.ids.length}
            onClick={() => {
              setMode("view");
              void c.save();
            }}
          >
            Save repositories
          </Button>
        )}
        {removing && (
          <Button appearance="danger" isDisabled={busy} onClick={c.disconnect}>
            Remove GitHub connection
          </Button>
        )}
      </ModalFooter>
    </ModalDialog>
  );
}
