import { token } from "@atlaskit/tokens";
import type { ReactNode } from "react";

const colors = {
  success: token("color.icon.success"),
  warning: token("color.icon.warning"),
  danger: token("color.icon.danger"),
  neutral: token("color.icon.subtle"),
};

export const Indicator = ({
  tone,
  children,
}: {
  tone: keyof typeof colors;
  children: ReactNode;
}) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: colors[tone] }}
    />
    {children}
  </span>
);
