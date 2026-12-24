import { useEffect, useState } from "react";
import { InlineNotice } from "@faako/ui";
import { WATER_ACTIVITY_GROUPS } from "@faako/water-domain/waterActivity";
import PortalAction from "../../../components/PortalAction.jsx";
import { faRotateRight } from "../../../icons/iconSet.js";
import { reebsApiResponse } from "../../../api/client.js";
import LoadingSkeleton from "../../../components/LoadingSkeleton.jsx";

const activityUrl = (type, before) => {
  const params = new URLSearchParams({ activity: "1" });
  if (type !== "all") params.set("type", type);
  if (before) params.set("before", String(before));
  return `/api/water?${params}`;
};

// Activity (owner and admin): Water events from the audit log, newest first.
// Read only; nothing here changes a record.
export default function WaterActivity({ type, onTypeChange, formatDateTime }) {
  const group = WATER_ACTIVITY_GROUPS.find((option) => option.value === type) || WATER_ACTIVITY_GROUPS[0];
  const [state, setState] = useState({ loading: true, loadingMore: false, error: "", entries: [], nextBefore: null });

  const load = async (before = null) => {
    setState((previous) => ({ ...previous, error: "", ...(before ? { loadingMore: true } : { loading: true, entries: [] }) }));
    try {
      const response = await reebsApiResponse(activityUrl(group.value, before));
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.entries)) throw new Error(data?.error || "Activity could not load. Refresh to try again.");
      setState((previous) => ({
        loading: false, loadingMore: false, error: "",
        entries: before ? [...previous.entries, ...data.entries] : data.entries,
        nextBefore: data.nextBefore ?? null,
      }));
    } catch (error) {
      setState((previous) => ({ ...previous, loading: false, loadingMore: false, error: error.message }));
    }
  };

  useEffect(() => {
    load();
    // Reload from the top whenever the type changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.value]);

  return (
    <section className="water-module-ledgers">
      <article id="water-activity" tabIndex={-1} aria-label="Water activity" className="admin-card water-module-table-card">
        <div className="water-module-card-head">
          <div><h2 className="water-module-card-title">{group.label}</h2></div>
        </div>
        <div className="water-module-status-filters" aria-label="Activity types">
          {WATER_ACTIVITY_GROUPS.map((option) => (
            <button key={option.value} type="button" aria-pressed={group.value === option.value}
              className={`water-module-status-filter ${group.value === option.value ? "is-active" : ""}`}
              onClick={() => onTypeChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
        {state.error ? <InlineNotice tone="error" compact title="Activity unavailable" message={state.error} /> : null}
        {state.loading ? <LoadingSkeleton label="Loading activity…" />
          : state.entries.length ? <ol className="water-activity-list" aria-label={`${group.label} log`}>
            {state.entries.map((entry) => (
              <li key={entry.id} className="water-activity-entry">
                <div className="water-activity-head">
                  <strong>{entry.label}</strong>
                  <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
                </div>
                <span className="water-activity-meta">{[entry.actor, entry.target].filter(Boolean).join(" · ")}</span>
                {entry.details.length ? <ul className="water-activity-details">
                  {entry.details.map((detail) => <li key={detail}>{detail}</li>)}
                </ul> : null}
              </li>
            ))}
          </ol> : !state.error ? <p className="water-module-empty">No Water activity recorded yet.</p> : null}
        {state.nextBefore && !state.loading ? <div className="water-settings-actions">
          <PortalAction icon={faRotateRight} label={state.loadingMore ? "Loading…" : "Show older activity"}
            onClick={() => load(state.nextBefore)} disabled={state.loadingMore} />
        </div> : null}
      </article>
    </section>
  );
}
