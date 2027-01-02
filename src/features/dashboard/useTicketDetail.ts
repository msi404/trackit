import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { usePreference } from "@/lib/usePreference";
import type { Ticket } from "@/types/workspace";
import { ticketActivity } from "./activity";
import { type TicketTab, useDashboard } from "./context";
import { usePage } from "./usePage";

const timeModes = ["leadTime", "cycleTime"] as const;
export const useTicketDetail = (ticket: Ticket, initialTab: TicketTab) => {
  const [expanded, expand] = useState(false);
  const activity = useRef<HTMLDivElement>(null);
  const [mode, chooseMode] = usePreference(
    "trackit.ticketTime",
    timeModes,
    "leadTime",
  );
  const [filter, select] = useState<{ status: string; timed: boolean }>();
  const status = filter?.status;
  const period = ticket[mode];
  const { sample, activityDate, missingComments, snapshot } = useDashboard();
  const unavailable = missingComments.includes(ticket.key);
  const { groups, sources } = useMemo(() => ticketActivity(ticket), [ticket]);
  const included =
    filter?.timed && period
      ? groups.slice(period.startIndex, period.endIndex)
      : groups;
  const history = status
    ? included.filter((g) => g.visit.status === status)
    : groups;
  const thread = usePage(ticket.comments);
  const pageNotes = new Set(thread.items);

  const scroll = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(
    ["history", "comments", "links"].indexOf(initialTab),
  );
  const jumpToActivity = () => {
    if (scroll.current && activity.current)
      scroll.current.scrollTop = activity.current.offsetTop;
  };
  const changeTab = (next: number) => {
    setTab(next);
    jumpToActivity();
  };
  const intro = useRef<HTMLDivElement>(null);
  const detailsScroll = useRef<HTMLDivElement>(null);
  const timePanel = useRef<HTMLDivElement>(null);
  const jumpToDetails = (section: "details" | "time") => {
    if (!detailsScroll.current) return;
    detailsScroll.current.scrollTop =
      section === "details" ? 0 : (timePanel.current?.offsetTop ?? 0);
  };
  const showHistory = (next?: string, timed = false) => {
    select(next ? { status: next, timed } : undefined);
    changeTab(0);
  };

  return {
    intro,
    initialTab,
    expanded,
    expand,
    activity,
    scroll,
    jumpToActivity,
    details: snapshot?.ticketDetails?.[ticket.key],
    sprintName: snapshot?.scope.sprint?.name,
    status,
    timeIndex: timeModes.indexOf(mode),
    changeTime: (index: number) => {
      if (timeModes[index] !== mode) {
        if (filter?.timed) select(undefined);
        chooseMode(timeModes[index]);
      }
    },
    showTimedVisits: (next?: string) => showHistory(next, true),
    detailsScroll,
    timePanel,
    jumpToDetails,
    showHistory,
    sample,
    activityDate,
    unavailable,
    deferred: snapshot?.deferredComments?.[ticket.key],
    commentGroups: groups.flatMap(({ visit, comments, index }) => {
      const notes = comments.filter((note) => pageNotes.has(note));
      return notes.length ? [{ visit, index, notes }] : [];
    }),
    sources,
    history,
    thread,

    tab,
    changeTab,
  };
};

// Wait for the modal portal to mount. If the description loads later,
// keep a direct link aligned until the user scrolls away.
export const useActivityEntry = ({
  intro,
  activity,
  scroll,
  initialTab,
}: ReturnType<typeof useTicketDetail>) => {
  useEffect(() => {
    const container = scroll.current;
    const header = intro.current;
    const stream = activity.current;
    if (!container || !header || !stream || initialTab === "history") return;
    container.scrollTop = stream.offsetTop;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      container.scrollTop = stream.offsetTop;
    });
    const release = () => {
      if (Math.abs(container.scrollTop - stream.offsetTop) > 2)
        observer.disconnect();
    };
    observer.observe(header);
    container.addEventListener("scroll", release);
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", release);
    };
  }, [intro, activity, scroll, initialTab]);
};

const relativeDay = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function calendarDay(date: Date) {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
  );
}

export const useActivityDay = (
  scroll: RefObject<HTMLDivElement | null>,
  activity: RefObject<HTMLDivElement | null>,
) => {
  const [day, setDay] = useState("");
  useEffect(() => {
    const container = scroll.current;
    const stream = activity.current;
    if (!container || !stream) return;
    const times = stream.querySelectorAll<HTMLTimeElement>("time[datetime]");
    const update = () => {
      if (!times.length) return setDay("");
      const top = container.getBoundingClientRect().top + 70;
      let index = 0;
      while (
        index + 1 < times.length &&
        times[index + 1].getBoundingClientRect().top <= top
      )
        index++;
      const days =
        calendarDay(new Date(times[index].dateTime)) - calendarDay(new Date());
      setDay(Number.isFinite(days) ? relativeDay.format(days, "day") : "");
    };
    update();
    container.addEventListener("scroll", update, { passive: true });
    return () => container.removeEventListener("scroll", update);
  });
  return day;
};
