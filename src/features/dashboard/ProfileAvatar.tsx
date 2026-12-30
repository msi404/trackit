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
  kind: "comments" | "assignees";
  id: string;
  size: "small" | "medium";
}) => {
  const { snapshot } = useDashboard();
  const profiles = snapshot?.avatars;
  const src = profiles?.images[profiles[kind][id]];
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
