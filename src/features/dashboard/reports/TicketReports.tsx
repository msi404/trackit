import { Pressable } from "@atlaskit/primitives/compiled";
import type { Ticket } from "@/types/workspace";
export const TicketLink = ({ ticket }: { ticket: Ticket }) => {
  return (
    <div className="flex flex-col items-start">
      <Pressable data-link="report-ticket" aria-haspopup="dialog">
        {ticket.key}
      </Pressable>
      <span className="line-clamp-2 whitespace-normal break-words">
        {ticket.title}
      </span>
    </div>
  );
};
