import Tooltip from "@atlaskit/tooltip";
import { createContext, type ReactNode, useContext } from "react";
import { ClockIcon } from "@/lib/icons";
import { usePreference } from "@/lib/usePreference";
import { DisplayMenu } from "./DisplayMenu";
import { duration, type TimeUnit, timeUnits } from "./format";

const TimeContext = createContext<{
  unit: TimeUnit;
  choose: (unit: TimeUnit) => void;
} | null>(null);

export const TimeProvider = ({ children }: { children: ReactNode }) => {
  const [unit, choose] = usePreference("trackit.timeUnit", timeUnits, "Auto");
  return <TimeContext value={{ unit, choose }}>{children}</TimeContext>;
};

export function useTimeUnit() {
  const state = useContext(TimeContext);
  if (!state) throw new Error("Time display requires a TimeProvider");
  return state;
}

const unitDescriptions = {
  Auto: "Best unit for each duration",
  Precise: "Days, hours and minutes",
  Hours: "Hours and minutes",
  Days: "24 hours per day",
  Weeks: "7 days per week",
  Months: "30 days per month",
};

export const TimeUnitPicker = () => {
  const { unit, choose } = useTimeUnit();
  return (
    <DisplayMenu
      label="Time unit"
      icon={ClockIcon}
      value={unit}
      onChange={choose}
      options={timeUnits.map((value) => ({
        value,
        label: value === "Auto" ? "Auto units" : value,
        description: unitDescriptions[value],
      }))}
    />
  );
};

export const Duration = ({ ms }: { ms: number }) => {
  const { unit } = useTimeUnit();
  const label = duration(ms, unit);
  const hours = duration(ms, "Hours");
  const detail = label.endsWith("mo") ? `${hours} · 30 days per month` : hours;
  const value = (
    <span
      className={unit === "Precise" ? "whitespace-normal" : "whitespace-nowrap"}
      aria-description={label === hours ? undefined : detail}
    >
      {label}
    </span>
  );
  return label === hours ? (
    value
  ) : (
    <Tooltip tag="span" content={detail}>
      {value}
    </Tooltip>
  );
};
