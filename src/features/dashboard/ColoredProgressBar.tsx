import ProgressBar from "@atlaskit/progress-bar";
import type { CSSProperties } from "react";

export const ColoredProgressBar = ({
  color,
  value,
  ariaLabel,
}: {
  color: string;
  value: number;
  ariaLabel: string;
}) => {
  // Atlaskit has no custom fill prop. Scope its default fill token to one bar.
  const style = { "--ds-background-neutral-bold": color } as CSSProperties;
  return (
    <div style={style}>
      <ProgressBar value={value} ariaLabel={ariaLabel} />
    </div>
  );
};
