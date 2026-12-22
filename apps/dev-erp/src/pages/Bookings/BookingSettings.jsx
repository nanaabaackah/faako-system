import React, { useEffect, useState } from "react";
import { AnimatedLoadingState, DateField, ERPPrimaryAction, ERPSecondaryAction, SelectField, TimeField } from "@faako/ui";
import { useTransientToast } from "../../hooks/useTransientToast";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../api/client";
import { WEEKDAYS, formatDay, minutesToTime, timeToMinutes, timezoneLabel } from "./bookingSchedule";

const TIMEZONES = ["Africa/Accra", "Africa/Lagos", "Africa/Nairobi", "America/Edmonton", "America/Halifax", "America/New_York", "America/Toronto", "America/Vancouver", "Europe/London"];
const RULES = [
  { name: "defaultDurationMinutes", label: "Usual length", options: [30, 60, 90] },
  { name: "slotStepMinutes", label: "Offer a start time every", options: [15, 30, 60] },
  { name: "minimumNoticeMinutes", label: "Shortest notice", options: [5, 60, 120, 240, 720, 1440, 2880] },
  { name: "bufferMinutes", label: "Gap between appointments", options: [0, 10, 15, 30, 60] },
];
const lengthLabel = (minutes) => {
  if (!minutes) return "None";
  const [amount, unit] = minutes < 60 || minutes % 60 ? [minutes, "minute"] : minutes < 1440 ? [minutes / 60, "hour"] : [minutes / 1440, "day"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
};
const DEFAULT_RANGE = { startMinute: 540, endMinute: 1080 };

const hoursSummary = (hours) => hours.length
  ? WEEKDAYS.filter(([weekday]) => hours.some((item) => item.weekday === weekday)).map(([, name]) => name.slice(0, 3)).join(", ")
  : "No working hours";

const ProviderHours = ({ provider, busy, onSave }) => {
  const [hours, setHours] = useState(provider.hours);
  const change = (weekday, index, patch) => setHours((all) => {
    const rows = all.filter((item) => item.weekday === weekday).map((item, position) => (position === index ? { ...item, ...patch } : item));
    return [...all.filter((item) => item.weekday !== weekday), ...rows];
  });
  const invalid = hours.some((item) => item.startMinute >= item.endMinute);
  return (
    <div className="booking-hours">
      {WEEKDAYS.map(([weekday, name]) => {
        const ranges = hours.filter((item) => item.weekday === weekday);
        return (
          <div className="booking-hours__day" key={weekday}>
            <label className="booking-check">
              <input type="checkbox" checked={ranges.length > 0} disabled={busy}
                onChange={(event) => setHours((all) => (event.target.checked
                  ? [...all, { weekday, ...DEFAULT_RANGE }]
                  : all.filter((item) => item.weekday !== weekday)))} />
              <span>{name}</span>
            </label>
            {ranges.map((range, index) => (
              <div className="booking-hours__range" key={index}>
                <TimeField ariaLabel={`${name} start`} disabled={busy} value={minutesToTime(range.startMinute)} onChangeValue={(value) => change(weekday, index, { startMinute: timeToMinutes(value) })} />
                <span>to</span>
                <TimeField ariaLabel={`${name} end`} disabled={busy} value={minutesToTime(range.endMinute)} onChangeValue={(value) => change(weekday, index, { endMinute: timeToMinutes(value) })} />
              </div>
            ))}
          </div>
        );
      })}
      {invalid ? <p className="notice is-error" role="alert">Each end time must be after its start time.</p> : null}
      <ERPSecondaryAction className="button button-ghost" disabled={busy || invalid} onClick={() => onSave(hours)}>Save hours</ERPSecondaryAction>
    </div>
  );
};

const ProviderTimeOff = ({ provider, busy, onAdd, onRemove }) => {
  const [range, setRange] = useState({ startDate: "", endDate: "" });
  const ready = range.startDate && range.endDate && range.endDate >= range.startDate;
  return (
    <div className="booking-time-off">
      {provider.timeOff.map((item) => (
        <div className="booking-time-off__item" key={item.id}>
          <span>{formatDay(item.startDate)}{item.endDate === item.startDate ? "" : ` to ${formatDay(item.endDate)}`}</span>
          <button className="button button-ghost" type="button" disabled={busy} onClick={() => onRemove(item.id)}
            aria-label={`Remove time off from ${formatDay(item.startDate)}`}>Remove</button>
        </div>
      ))}
      <div className="bookings-datetime-row">
        <DateField fieldClassName="form-field" label="First day off" value={range.startDate} disabled={busy}
          onChangeValue={(startDate) => setRange((current) => ({ startDate, endDate: current.endDate && current.endDate >= startDate ? current.endDate : startDate }))} />
        <DateField fieldClassName="form-field" label="Last day off" value={range.endDate} disabled={busy}
          onChangeValue={(endDate) => setRange((current) => ({ ...current, endDate }))} />
      </div>
      <ERPSecondaryAction className="button button-ghost" disabled={busy || !ready}
        onClick={async () => { if (await onAdd(range)) setRange({ startDate: "", endDate: "" }); }}>Add time off</ERPSecondaryAction>
    </div>
  );
};

/** Appointment settings, shown both in the drawer and on the Settings page. */
const BookingSettings = ({ settings, onSettingsChange, onProvidersChange }) => {
  const [data, setData] = useState(null);
  const [newUserId, setNewUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  const [loadError, setLoadError] = useState("");
  // Toasts stay visible wherever the page or drawer is scrolled.
  useTransientToast({ id: "booking-settings", feedback, setFeedback, consumeTones: ["success", "error"] });

  const reload = async () => setData(await apiGet("/api/bookings/providers", { fallbackMessage: "Unable to load providers." }));
  useEffect(() => { reload().catch((error) => setLoadError(error.message)); }, []);

  const run = async (action, message) => {
    if (busy) return false;
    setBusy(true);
    setFeedback({ tone: "", message: "" });
    try {
      await action();
      setFeedback({ tone: "success", message });
      return true;
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
      return false;
    } finally { setBusy(false); }
  };
  const changeProviders = (action, message) => run(async () => {
    await action();
    await reload();
    await onProvidersChange?.();
  }, message);
  const saveSettings = (changes, message) => run(async () => {
    onSettingsChange(await apiPost("/api/bookings/settings", changes, { fallbackMessage: "Unable to save settings." }));
    await reload();
  }, message);

  const timezones = TIMEZONES.includes(settings.timezone) ? TIMEZONES : [settings.timezone, ...TIMEZONES];
  return (
    <div className="booking-settings__content">
      {loadError ? <div className="notice is-error" role="alert">{loadError}</div> : null}
      <SelectField fieldClassName="form-field" label="Timezone" value={settings.timezone} disabled={busy}
        onChange={(event) => saveSettings({ timezone: event.target.value }, "Timezone saved.")}>
        {timezones.map((timezone) => <option key={timezone} value={timezone}>{timezoneLabel(timezone)}</option>)}
      </SelectField>
      <div className="booking-settings__rules">
        {RULES.map(({ name, label, options }) => (
          <SelectField key={name} fieldClassName="form-field" label={label} value={String(settings[name] ?? "")} disabled={busy}
            onChange={(event) => saveSettings({ [name]: Number(event.target.value) }, `${label} saved.`)}>
            {options.map((minutes) => <option key={minutes} value={String(minutes)}>{lengthLabel(minutes)}</option>)}
          </SelectField>
        ))}
      </div>
      <p className="muted">These apply when clients book. You can still add an appointment at any free time.</p>
      <label className="booking-check">
        <input type="checkbox" checked={Boolean(settings.remindersEnabled)} disabled={busy || (settings.emailAvailable === false && !settings.remindersEnabled)}
          onChange={(event) => { const remindersEnabled = event.target.checked; void saveSettings({ remindersEnabled }, remindersEnabled ? "Client reminders are on." : "Client reminders are off."); }} />
        <span>Email clients 24 hours and 1 hour before</span>
      </label>
      {settings.emailAvailable === false ? <p className="muted">Email is not set up, so reminders cannot be sent.</p> : null}
      <section className="booking-settings__section" aria-labelledby="booking-providers-heading">
        <h3 id="booking-providers-heading">Providers</h3>
        {!data ? (loadError ? null : <AnimatedLoadingState compact title="Loading providers" />) : (
          <>
            {data.providers.length ? null : <p className="muted">No providers yet. Clients book one shared calendar.</p>}
            {data.providers.map((provider) => (
              <details className="booking-provider" key={provider.id}>
                <summary>
                  <strong>{provider.name}</strong>
                  <span className="muted">{!provider.isActive ? "Not taking bookings" : provider.isBookable ? hoursSummary(provider.hours) : "Account not active"}</span>
                </summary>
                <label className="booking-check">
                  <input type="checkbox" checked={provider.isActive} disabled={busy}
                    onChange={(event) => { const isActive = event.target.checked; void changeProviders(() => apiPatch(`/api/bookings/providers/${provider.id}`, { isActive }), isActive ? `${provider.name} can be booked.` : `${provider.name} can no longer be booked. Existing appointments are unchanged.`); }} />
                  <span>Takes bookings</span>
                </label>
                <h4>Working hours</h4>
                <ProviderHours key={JSON.stringify(provider.hours)} provider={provider} busy={busy}
                  onSave={(hours) => changeProviders(() => apiPatch(`/api/bookings/providers/${provider.id}`, { hours }), "Working hours saved.")} />
                <h4>Time off</h4>
                <ProviderTimeOff provider={provider} busy={busy}
                  onAdd={(range) => changeProviders(() => apiPost(`/api/bookings/providers/${provider.id}/time-off`, range), "Time off added.")}
                  onRemove={(id) => changeProviders(() => apiDelete(`/api/bookings/providers/${provider.id}/time-off/${id}`), "Time off removed.")} />
              </details>
            ))}
            {data.availableUsers.length ? (
              <div className="booking-settings__add">
                <SelectField fieldClassName="form-field" label="Add a provider" value={newUserId} disabled={busy} onChange={(event) => setNewUserId(event.target.value)}>
                  <option value="">Choose a user</option>
                  {data.availableUsers.map((user) => <option key={user.id} value={String(user.id)}>{user.name}</option>)}
                </SelectField>
                <ERPPrimaryAction className="button button-primary" disabled={busy || !newUserId}
                  onClick={async () => { if (await changeProviders(() => apiPost("/api/bookings/providers", { userId: Number(newUserId) }), "Provider added with weekday hours, 09:00 to 18:00.")) setNewUserId(""); }}>Add</ERPPrimaryAction>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
};

export default BookingSettings;
