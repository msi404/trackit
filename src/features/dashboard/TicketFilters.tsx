import Button from "@atlaskit/button/default/button";
import {
  DropdownItemCheckbox,
  DropdownItemCheckboxGroup,
} from "@atlaskit/dropdown-menu";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import { useId } from "react";
import { ChevronDownIcon, FilterIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { type TicketFilter, useTicketFilters } from "./useTicketFilters";

export const TicketFilters = ({
  tickets,
  missing,
  selected,
  onChange,
}: {
  tickets: Ticket[];
  missing: Set<string>;
  selected: TicketFilter[];
  onChange: (filters: TicketFilter[]) => void;
}) => {
  const id = useId();
  const { groups, option } = useTicketFilters(
    tickets,
    missing,
    selected,
    onChange,
  );
  return (
    <DropdownMenu<HTMLButtonElement>
      placement="bottom-end"
      menuLabel="Ticket filters"
      trigger={({ triggerRef, ...props }) => (
        <Button
          {...props}
          ref={triggerRef}
          iconBefore={FilterIcon}
          iconAfter={ChevronDownIcon}
          isSelected={selected.length > 0 || props.isSelected}
        >
          Filters{selected.length > 0 && ` (${selected.length})`}
        </Button>
      )}
    >
      {groups.map(({ field, options }, groupIndex) => {
        const groupId = `${id}-${groupIndex}`;
        return (
          <DropdownItemCheckboxGroup key={field} title={field} id={groupId}>
            {options.map(([value, ticket], index) => {
              return (
                <DropdownItemCheckbox
                  key={value}
                  id={`${groupId}-${index}`}
                  {...option(field, value)}
                  shouldTitleWrap
                >
                  {field === "Issue type" && ticket ? (
                    <span className="flex items-center gap-2">
                      <span aria-hidden>
                        <IssueTypeIcon item={ticket} />
                      </span>
                      {value}
                    </span>
                  ) : (
                    value
                  )}
                </DropdownItemCheckbox>
              );
            })}
          </DropdownItemCheckboxGroup>
        );
      })}
    </DropdownMenu>
  );
};
