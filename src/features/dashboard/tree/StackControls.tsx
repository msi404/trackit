import IconButton from "@atlaskit/button/icon/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import type { useStackPages } from "./useStackPages";
export const StackControls = ({
  label,
  index,
  last,
  go,
}: NonNullable<ReturnType<typeof useStackPages>["controls"]>) => (
  <nav
    className="nodrag flex shrink-0 items-center gap-1 text-xs tabular-nums"
    aria-label={`${label} pages`}
  >
    <IconButton
      icon={ChevronLeftIcon}
      label="Previous Page"
      spacing="compact"
      appearance="subtle"
      isDisabled={index === 0}
      onClick={() => go(index - 1)}
    />
    <span aria-live="polite">
      {index + 1} / {last + 1}
    </span>
    <IconButton
      icon={ChevronRightIcon}
      label="Next Page"
      spacing="compact"
      appearance="subtle"
      isDisabled={index === last}
      onClick={() => go(index + 1)}
    />
  </nav>
);
