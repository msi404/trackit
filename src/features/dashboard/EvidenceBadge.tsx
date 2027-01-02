import Lozenge, { type NewLozengeProps } from "@atlaskit/lozenge";
import {
  BugIcon,
  ClockIcon,
  DataFlowIcon,
  DecisionIcon,
  InfoIcon,
  LinkIcon,
  ShieldIcon,
  UndoIcon,
} from "@/lib/icons";

const area = { appearance: "accent-teal", iconBefore: DataFlowIcon } as const;
const dependency = {
  appearance: "accent-purple",
  iconBefore: LinkIcon,
} as const;

// These are display treatments for the evidence labels supplied by Rust.
const badges = new Map<string, NewLozengeProps>([
  ["Answer", { appearance: "success" }],
  ["Backend", area],
  ["Frontend", area],
  ["Product", area],
  ["Test environment", area],
  ["External dependency", area],
  ["Dependency", dependency],
  ["Blocking dependency", dependency],
  ["Failure reported", { appearance: "danger", iconBefore: BugIcon }],
  ["Decision needed", { appearance: "accent-teal", iconBefore: DecisionIcon }],
  [
    "Clarification requested",
    { appearance: "information", iconBefore: InfoIcon },
  ],
  ["Access needed", { appearance: "accent-magenta", iconBefore: ShieldIcon }],
  ["Test data needed", { appearance: "accent-yellow" }],
  ["Environment unavailable", { appearance: "warning" }],
  [
    "Waiting for deployment",
    { appearance: "accent-orange", iconBefore: ClockIcon },
  ],
  ["Accidental move", { appearance: "accent-blue", iconBefore: UndoIcon }],
  ["Defect disputed", { appearance: "warning" }],
]);

export const OutcomeBadge = ({ label }: { label: "Resolved" | "Answered" }) => (
  <span className="pending-outcome">
    <Lozenge appearance="accent-green">{label}</Lozenge>
  </span>
);

export const EvidenceBadge = ({ label }: { label: string }) => {
  return <Lozenge {...badges.get(label)}>{label}</Lozenge>;
};
