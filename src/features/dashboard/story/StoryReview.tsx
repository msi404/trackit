import Button from "@atlaskit/button/default/button";
import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import SectionMessage from "@atlaskit/section-message";
import { LoadingSection } from "@/components/LoadingSection";
import { errorMessage } from "@/services/workspace";
import type { Scope, Ticket } from "@/types/workspace";
import { ReviewForm } from "./ReviewForm";
import { useLocalModels, useStoryContext } from "./useStoryReview";
import "./story.css";

export const StoryReview = ({
  ticket,
  scope,
  sample,
  close,
}: {
  ticket: Ticket;
  scope: Scope;
  sample: boolean;
  close: () => void;
}) => {
  const { context, savedOnly, showSaved } = useStoryContext(
    scope,
    ticket,
    sample,
  );
  const models = useLocalModels();
  return (
    <ModalDialog
      label="Story review"
      width="min(1240px, calc(100vw - 48px))"
      height="min(850px, calc(100dvh - 72px))"
      onClose={close}
      shouldReturnFocus
      shouldCloseOnOverlayClick={false}
    >
      <ModalHeader hasCloseButton closeButtonLabel="Close story review">
        <ModalTitle>Story review · {ticket.key}</ModalTitle>
        <span className="ml-3 truncate border-l pl-3 text-sm text-muted-foreground">
          {scope.project.name} · {scope.sprint?.name ?? "Entire project"}
        </span>
      </ModalHeader>
      {context.error ? (
        <ModalBody>
          <SectionMessage
            appearance="warning"
            title="Could not load story context"
          >
            {errorMessage(context.error)}
            <div className="mt-3 flex gap-2">
              <Button onClick={() => void context.refetch()}>Try again</Button>
              {!savedOnly && (
                <Button onClick={showSaved}>Use saved context</Button>
              )}
            </div>
          </SectionMessage>
        </ModalBody>
      ) : !context.data || models.isPending ? (
        <ModalBody>
          <LoadingSection label="Loading story and local models" />
        </ModalBody>
      ) : (
        <ReviewForm initial={context.data} models={models} close={close} />
      )}
    </ModalDialog>
  );
};
