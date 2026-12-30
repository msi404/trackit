import Avatar from "@atlaskit/avatar";
import { useState } from "react";
import { useDashboard } from "./context";

export const ProfileAvatar = ({
  name,
  kind,
  id,
  size,
}: {
  name: string;
  kind: "comments" | "assignees" | "reporters" | "uploaders";
  id: string;
  size: "small" | "medium";
}) => {
  const { snapshot } = useDashboard();
  const profiles = snapshot?.avatars;
  const index = profiles?.[kind]?.[id];
  const src = index == null ? undefined : profiles?.images[index];
  const [failed, setFailed] = useState<string>();
  const photo = src && src !== failed ? src : undefined;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0"
      onErrorCapture={() => setFailed(src)}
    >
      <Avatar size={size} src={photo}>
        {!photo && initials && name !== "Jira user" ? (
          <span className="profile-initials" data-size={size}>
            {initials}
          </span>
        ) : undefined}
      </Avatar>
    </span>
  );
};
