import Lozenge, { type NewLozengeColor } from "@atlaskit/lozenge";
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import type { ReactNode } from "react";
import type { Reason, Ticket } from "@/types/workspace";
import { pendingActivity } from "./activity";
import { useDashboard } from "./context";
import { VisitEvidence } from "./Discussion";

const reasonAppearance = {
  Bug: "danger",
  Clarification: "information",
  "Business question": "accent-teal",
  "Dependency blocker": "accent-purple",
  "Test environment": "accent-green",
  "Missing access": "accent-magenta",
  "Missing test data": "accent-yellow",
  "Deployment delay": "accent-orange",
  "Accidental move": "accent-blue",
  Uncategorized: "neutral",
} as const satisfies Record<Reason, NewLozengeColor>;

export const ReasonTag = ({ reason }: { reason: Reason }) => (
  <Lozenge appearance={reasonAppearance[reason]} maxWidth="100%">
    {reason}
  </Lozenge>
);

export const EvidenceDialog = ({
  ticket,
  index,
  summary,
  footer,
  close,
}: {
  ticket: Ticket;
  index: number;
  summary: ReactNode;
  footer: ReactNode;
  close: () => void;
}) => {
  const { report } = useDashboard();
  const visit = ticket.visits[index];
  return (
    <ModalDialog width="large" onClose={close} shouldReturnFocus>
      <ModalHeader hasCloseButton closeButtonLabel="Close evidence dialog">
        <ModalTitle>Review evidence · {ticket.key}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="evidence-dialog-body text-[13px]">
          <p className="font-semibold">{ticket.title}</p>
          <div className="mt-2 mb-3 flex flex-wrap items-center gap-2">
            {summary}
            {visit.area && visit.area !== visit.reason && (
              <span className="text-muted-foreground">Area · {visit.area}</span>
            )}
            <span className="ml-auto text-muted-foreground">{report.name}</span>
          </div>
          <div className="rounded-md bg-muted">
            <VisitEvidence
              activity={pendingActivity(ticket)}
              index={index}
              ticket={ticket}
            />
          </div>
        </div>
      </ModalBody>
      <ModalFooter>{footer}</ModalFooter>
    </ModalDialog>
  );
};
