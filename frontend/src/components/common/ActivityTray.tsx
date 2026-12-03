import { useEffect, useState } from "react";
import { isDemo } from "../../lib/demo";
import { dismissActivity, formatBytes, formatDuration, useActivities, type Activity } from "../../lib/activity";

const icons: Record<Activity["kind"], string> = {
  upload: "ti-cloud-upload",
  download: "ti-download",
  delete: "ti-trash",
  move: "ti-arrows-move",
  rename: "ti-pencil",
  create: "ti-folder-plus",
  visibility: "ti-eye",
  restore: "ti-restore",
  purge: "ti-trash-x",
  sync: "ti-refresh",
};

// Bottom-right list of running and just-finished operations, with progress and elapsed time.
function ActivityTray() {
  const activities = useActivities();
  const [now, setNow] = useState(() => Date.now());
  const running = activities.some((activity) => activity.status === "running");

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [running]);

  if (!activities.length || isDemo) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {activities.slice(-5).map((activity) => (
        <ActivityCard key={activity.id} activity={activity} now={Math.max(now, activity.startedAt)} />
      ))}
    </div>
  );
}

function ActivityCard({ activity, now }: { activity: Activity; now: number }) {
  const elapsed = (activity.finishedAt ?? now) - activity.startedAt;
  const percent = activity.progress !== undefined ? Math.round(activity.progress * 100) : undefined;
  const speed = activity.loaded && elapsed > 300 ? activity.loaded / (elapsed / 1000) : undefined;

  let detail = activity.detail ?? "";
  if (activity.status === "running" && !activity.detail && activity.total) {
    detail = `${formatBytes(activity.loaded ?? 0)} of ${formatBytes(activity.total)}${speed ? ` · ${formatBytes(speed)}/s` : ""}`;
  }

  return (
    <div className="pointer-events-auto overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
      <div className="flex items-start gap-3 px-3 py-2.5">
        <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
          activity.status === "error" ? "bg-red-50 text-red-600" : activity.status === "done" ? "bg-green-50 text-green-600" : "bg-blue-50 text-blue-600"
        }`}>
          <i className={`ti ${activity.status === "running" ? "ti-loader-2 animate-spin" : activity.status === "done" ? "ti-check" : "ti-alert-triangle"} text-base`} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <i className={`ti ${icons[activity.kind]} text-xs text-gray-400`} />
            <p className="truncate text-xs font-semibold text-gray-900" title={activity.label}>{activity.label}</p>
          </div>
          <p className={`mt-0.5 truncate text-[11px] ${activity.status === "error" ? "text-red-600" : "text-gray-500"}`} title={activity.message ?? detail}>
            {activity.status === "error"
              ? activity.message ?? "Failed"
              : activity.status === "done"
                ? `Done in ${formatDuration(elapsed)}`
                : `${detail ? `${detail} · ` : ""}${formatDuration(elapsed)}`}
          </p>
        </div>
        {percent !== undefined && activity.status === "running" ? (
          <span className="mt-0.5 text-xs font-semibold tabular-nums text-blue-600">{percent}%</span>
        ) : null}
        {activity.status !== "running" ? (
          <button type="button" onClick={() => dismissActivity(activity.id)} className="grid h-6 w-6 place-items-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Dismiss">
            <i className="ti ti-x text-xs" />
          </button>
        ) : null}
      </div>
      {activity.status === "running" ? (
        <div className="h-1 w-full bg-gray-100">
          {percent !== undefined ? (
            <div className="h-full bg-blue-500 transition-[width] duration-200" style={{ width: `${Math.max(2, percent)}%` }} />
          ) : (
            <div className="activity-indeterminate h-full w-1/3 bg-blue-500" />
          )}
        </div>
      ) : null}
    </div>
  );
}

export default ActivityTray;
