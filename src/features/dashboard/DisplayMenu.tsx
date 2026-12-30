import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import type { IconProp } from "@atlaskit/button/variants/types";
import {
  DropdownItemRadio,
  DropdownItemRadioGroup,
} from "@atlaskit/dropdown-menu";
import { DropdownMenu } from "@atlaskit/dropdown-menu/dropdown-menu";
import { useId, useState } from "react";
import { ChevronDownIcon } from "@/lib/icons";

type Option<T> = { value: T; label: string; description?: string };

// Compose the same Atlaskit menu for short lists of workspace choices.
export const DisplayMenu = <T extends string | number>({
  label,
  icon,
  value,
  options,
  onChange,
  disabled = false,
  iconOnly = false,
}: {
  label: string;
  icon: IconProp;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  iconOnly?: boolean;
}) => {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const selected = options.find((item) => item.value === value);
  return (
    <DropdownMenu<HTMLButtonElement>
      placement={iconOnly ? "bottom-end" : "bottom-start"}
      menuLabel={label}
      isOpen={isOpen}
      onOpenChange={({ isOpen }) => setOpen(isOpen)}
      trigger={({ triggerRef, ...props }) =>
        iconOnly ? (
          <IconButton
            {...props}
            ref={triggerRef}
            icon={icon}
            label={label}
            appearance="subtle"
          />
        ) : (
          <Button
            {...props}
            ref={triggerRef}
            aria-label={label}
            aria-description={selected?.label}
            title={selected?.label}
            appearance="subtle"
            isDisabled={disabled}
            iconBefore={icon}
            iconAfter={ChevronDownIcon}
          >
            <span className="block max-w-[clamp(110px,15vw,280px)] truncate">
              {selected?.label}
            </span>
          </Button>
        )
      }
    >
      <DropdownItemRadioGroup title={label} id={id}>
        {options.map((option, index) => (
          <DropdownItemRadio
            id={`${id}-${index}`}
            shouldTitleWrap
            key={option.value}
            isSelected={option.value === value}
            description={option.description}
            onClick={() => {
              setOpen(false);
              onChange(option.value);
            }}
          >
            {option.label}
          </DropdownItemRadio>
        ))}
      </DropdownItemRadioGroup>
    </DropdownMenu>
  );
};
