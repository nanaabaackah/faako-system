import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, ERPModal, InlineNotice, TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";

// Owner and Superadmin: how long after a trip ends it completes automatically.
// The switch that turns automatic completion on is a deployment setting, so
// this only reports it.
export default function TripCloseoutSettings({ api, session, onClose, onSaved }) {
  const [state, setState] = useState({ loading: true, error: "", settings: null });
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    api.get("/api/agent/travel-plans/closeout-settings", { responseMode: "data" })
      .then(settings => { if (active) { setState({ loading: false, error: "", settings }); setDays(String(settings.autoCompleteDays)); } })
      .catch(nextError => { if (active) setState({ loading: false, error: nextError.message || "Settings could not be loaded.", settings: null }); });
    return () => { active = false; };
  }, [api]);
  const value = Number(days);
  const valid = Number.isInteger(value) && value >= 1 && value <= 90;
  const save = async event => {
    event.preventDefault();
    if (lock.current || !state.settings) return;
    if (!valid) { setError("Choose a whole number of days from 1 to 90."); return; }
    lock.current = true; setBusy(true); setError("");
    try {
      const settings = await api.post("/api/agent/travel-plans/closeout-settings", { responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken },
        json: { autoCompleteDays: value, expectedVersion: state.settings.version } });
      onSaved(settings);
    } catch (nextError) { setError(nextError.message || "Settings not saved."); }
    finally { lock.current = false; setBusy(false); }
  };
  const settings = state.settings;
  return <ERPModal open title="Trip closeout settings" onClose={() => !busy && onClose()} closeDisabled={busy} size="md"
    footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={onClose}>Cancel</Button>
      <Button type="submit" form="trip-closeout-settings-form" variant="primary" disabled={!settings} loading={busy} loadingLabel="Saving…">Save settings</Button></>}>
    {state.loading ? <AnimatedLoadingState layout="detail" count={2} title="Loading settings" message={null}/>
      : state.error ? <InlineNotice tone="danger" title="Settings unavailable" message={state.error}/>
      : <form id="trip-closeout-settings-form" className="trip-closeout__form" onSubmit={save} noValidate>
        {error && <InlineNotice tone="danger" dismissible={false} title="Settings not saved" message={error}/>}
        <InlineNotice tone={settings.automaticCompletion ? "info" : "warning"} dismissible={false}
          title={settings.automaticCompletion ? "Automatic completion is on" : "Automatic completion is off"}
          message={settings.automaticCompletion
            ? "Each day, trips with nothing blocking them complete once this many days have passed since they ended."
            : "Trips are only completed by staff for now. The days below take effect when it is switched on."}/>
        <TextField label="Days after the trip ends" type="number" inputMode="numeric" min={1} max={90} required value={days} disabled={busy}
          error={days !== "" && !valid ? "Choose a whole number from 1 to 90." : undefined}
          hint="Owners also receive a daily summary of trips completed and trips still waiting."
          onChange={event => { setError(""); setDays(event.target.value); }}/>
      </form>}
  </ERPModal>;
}
