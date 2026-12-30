import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import { DropdownItem } from "@atlaskit/dropdown-menu";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import { ChevronDownIcon, MoreIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { currentVisit } from "./activity";
import { statusStyles, useVisitCategory } from "./Status";

type Props = {
  ticket: Ticket;
  showHistory: (status?: string) => void;
  jumpTo: (section: "details" | "time") => void;
};

export const TicketStatusBar = ({ ticket, showHistory, jumpTo }: Props) => {
  const current = currentVisit(ticket);
  const category = useVisitCategory(ticket, current);
  return (
    <div className="ticket-status" data-category={category}>
      <DropdownMenu<HTMLButtonElement>
        shouldRenderToParent
        menuLabel="Status history"
        trigger={({ triggerRef, ...props }) => (
          <Button
            {...props}
            ref={triggerRef}
            appearance="subtle"
            data-ticket-status=""
            iconBefore={statusStyles[category].Icon}
            iconAfter={ChevronDownIcon}
            aria-label={`View history for ${current.status}`}
          >
            {current.status}
          </Button>
        )}
      >
        <DropdownItem onClick={() => showHistory(current.status)}>
          View visits to {current.status}
        </DropdownItem>
        <DropdownItem onClick={() => showHistory()}>
          View full history
        </DropdownItem>
      </DropdownMenu>
      <DropdownMenu<HTMLButtonElement>
        shouldRenderToParent
        menuLabel="Jump to details"
        placement="bottom-end"
        trigger={({ triggerRef, ...props }) => (
          <IconButton
            {...props}
            ref={triggerRef}
            appearance="subtle"
            label="Jump to ticket details"
            icon={MoreIcon}
            spacing="compact"
          />
        )}
      >
        <DropdownItem onClick={() => jumpTo("details")}>
          Ticket details
        </DropdownItem>
        <DropdownItem onClick={() => jumpTo("time")}>
          Time in status
        </DropdownItem>
      </DropdownMenu>
    </div>
  );
};
