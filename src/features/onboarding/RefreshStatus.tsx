import { useEffect, useState } from "react";
import type { WorkspaceController } from "./useWorkspace";

function useDelayedIndicator(active: boolean) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), 2000);
    return () => clearTimeout(timer);
  }, [active]);
  return active && visible;
}

export const SyncNotice = ({ active }: { active: boolean }) => {
  const show = useDelayedIndicator(active);
  return show ? <span role="status">Syncing…</span> : null;
};

const CheckedAt = ({ at }: { at: number }) => {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={new Date(at).toLocaleString()}
    >
      {minutes === 0
        ? "Checked just now"
        : `Checked ${minutes} minute${minutes === 1 ? "" : "s"} ago`}
    </time>
  );
};

export const RefreshStatus = ({
  refresh,
}: {
  refresh: WorkspaceController["refresh"];
}) => {
  const show = useDelayedIndicator(refresh.checking);
  if (refresh.offline) return "Offline · Showing saved data";
  if (show) return "Syncing…";
  if (refresh.error)
    return refresh.error.kind === "authentication"
      ? "Sign-in required"
      : "Showing saved data";
  if (refresh.lastSuccess) return <CheckedAt at={refresh.lastSuccess} />;
  return "Auto-refresh on";
};
