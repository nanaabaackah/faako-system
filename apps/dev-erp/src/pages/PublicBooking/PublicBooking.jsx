import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { AnimatedLoadingState, SelectField } from "@faako/ui";
import { buildApiUrl } from "../../api-url";
import { getSafeExternalUrl } from "../../utils/safeUrl";
import { addDays, formatDay, formatInTimezone, minutesToTime, timezoneLabel } from "../Bookings/bookingSchedule";
import "./PublicBooking.css";

const DEFAULT_ORG_SLUG = import.meta.env.VITE_DEFAULT_ORG_SLUG || "bynana-portfolio";
const DURATIONS = [30, 60, 90];
const PLATFORMS = { GOOGLE_MEET: "Google Meet", ZOOM: "Zoom", WHATSAPP: "WhatsApp call", FACETIME: "FaceTime" };
const EMPTY_FORM = { name: "", email: "", service: "", meetingPlatform: "GOOGLE_MEET", notes: "", company: "" };

const readJson = async (path, options, fallback) => {
  const response = await fetch(buildApiUrl(path), options);
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || fallback);
  return payload;
};

const PublicBooking = () => {
  const { orgSlug: orgParam } = useParams();
  const orgSlug = encodeURIComponent((orgParam || DEFAULT_ORG_SLUG).trim());
  const [organizationName, setOrganizationName] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  // Empty until the client chooses, so the organisation's usual length applies.
  const [chosenDuration, setChosenDuration] = useState("");
  const [providerId, setProviderId] = useState("");
  const [from, setFrom] = useState("");
  const [schedule, setSchedule] = useState(null);
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [isLoadingTimes, setIsLoadingTimes] = useState(true);
  const [timesError, setTimesError] = useState("");
  const [status, setStatus] = useState({ tone: "", message: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const latestRequest = useRef(0);
  const duration = chosenDuration || String(schedule?.durationMinutes ?? 60);

  useEffect(() => {
    let active = true;
    readJson(`/api/public/booking-settings/${orgSlug}`, undefined, "Unable to load appointment details.")
      .then((payload) => { if (active) setOrganizationName(payload.organizationName ?? ""); })
      .catch((error) => { if (active) setStatus({ tone: "error", message: error.message }); });
    return () => { active = false; };
  }, [orgSlug]);

  const loadTimes = useCallback(async () => {
    const request = ++latestRequest.current;
    setIsLoadingTimes(true);
    setTimesError("");
    setSelectedSlot(null);
    try {
      const query = new URLSearchParams();
      if (chosenDuration) query.set("duration", chosenDuration);
      if (from) query.set("from", from);
      if (providerId) query.set("providerId", providerId);
      const payload = await readJson(`/api/public/booking-slots/${orgSlug}?${query}`, undefined, "Unable to load available times.");
      // A slower, older reply must not replace the choice made since.
      if (request !== latestRequest.current) return;
      setSchedule(payload);
      setSelectedDay((current) => (payload.days.some((day) => day.date === current && day.slots.length)
        ? current
        : (payload.days.find((day) => day.slots.length) || payload.days[0]).date));
    } catch (error) {
      if (request === latestRequest.current) setTimesError(error.message);
    } finally {
      if (request === latestRequest.current) setIsLoadingTimes(false);
    }
  }, [chosenDuration, from, orgSlug, providerId]);
  useEffect(() => { void loadTimes(); }, [loadTimes]);

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const day = schedule?.days.find(({ date }) => date === selectedDay);
  const providers = schedule?.providers || [];
  const isReady = Boolean(form.name.trim() && form.email.trim() && selectedSlot && !isSubmitting);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isReady) return;
    setIsSubmitting(true);
    setStatus({ tone: "", message: "" });
    try {
      const booking = await readJson(`/api/public/bookings/${orgSlug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendeeName: form.name,
          attendeeEmail: form.email.trim(),
          title: form.service,
          description: form.notes,
          startAt: selectedSlot.startAt,
          endAt: selectedSlot.endAt,
          durationMinutes: Number(duration),
          meetingPlatform: form.meetingPlatform,
          company: form.company,
          ...(providerId ? { providerId: Number(providerId) } : {}),
        }),
      }, "Unable to book appointment.");
      setConfirmation({ ...booking, timezone: schedule.timezone });
      setForm(EMPTY_FORM);
      window.scrollTo({ top: 0 });
    } catch (error) {
      setStatus({ tone: "error", message: error.message });
    } finally {
      setIsSubmitting(false);
      // Whether it was booked or taken by someone else, the free times changed.
      void loadTimes();
    }
  };

  const safeMeetingLink = getSafeExternalUrl(confirmation?.meetingLink);

  return (
    <section className="page public-booking">
      <header className="public-booking__hero">
        <p className="eyebrow">Appointments</p>
        <h1>{organizationName || "Faako DEV ERP"}</h1>
        <h2>Book an Appointment</h2>
      </header>

      {confirmation ? (
        <div className="panel public-booking__confirmation" role="status">
          <h3>Appointment confirmed</h3>
          <p>
            {confirmation.title || "Appointment"}
            {confirmation.startAt ? ` · ${formatInTimezone(confirmation.startAt, confirmation.timezone)} (${timezoneLabel(confirmation.timezone)})` : ""}
          </p>
          {confirmation.provider ? <p className="muted">With {confirmation.provider.name}</p> : null}
          <p className="muted">Preferred platform: {PLATFORMS[confirmation.meetingPlatform] || "Not specified"}</p>
          <p className="muted">{safeMeetingLink ? "Meeting link ready." : "Joining details will be shared once available."}</p>
          <div className="public-booking__confirmation-actions">
            {safeMeetingLink ? <a className="button button-primary" href={safeMeetingLink} target="_blank" rel="noreferrer">Join meeting</a> : null}
            <button className="button button-ghost" type="button" onClick={() => setConfirmation(null)}>Book another</button>
          </div>
        </div>
      ) : (
        <form className="panel public-booking__form" onSubmit={handleSubmit}>
          <div className="public-booking__grid">
            {providers.length ? (
              <SelectField fieldClassName="form-field" label="Who would you like to meet?" value={providerId} onChange={(event) => setProviderId(event.target.value)}>
                <option value="">Anyone available</option>
                {providers.map((provider) => <option key={provider.id} value={String(provider.id)}>{provider.name}</option>)}
              </SelectField>
            ) : null}
            <SelectField fieldClassName="form-field" label="Duration" value={duration} onChange={(event) => setChosenDuration(event.target.value)}>
              {DURATIONS.map((minutes) => <option key={minutes} value={String(minutes)}>{minutes} minutes</option>)}
            </SelectField>
          </div>

          <section className="public-booking__availability" aria-labelledby="choose-time-heading">
            <div className="public-booking__availability-header">
              <div>
                <h3 id="choose-time-heading">Choose a time</h3>
                {schedule ? <p className="muted">Times are in {timezoneLabel(schedule.timezone)}</p> : null}
              </div>
              {schedule ? (
                <div className="public-booking__week">
                  <button className="button button-ghost" type="button" disabled={isLoadingTimes || schedule.from <= schedule.today}
                    onClick={() => setFrom(addDays(schedule.from, -7) < schedule.today ? schedule.today : addDays(schedule.from, -7))}>Earlier</button>
                  <button className="button button-ghost" type="button" disabled={isLoadingTimes || addDays(schedule.from, 7) > addDays(schedule.today, 180)}
                    onClick={() => setFrom(addDays(schedule.from, 7))}>Later</button>
                </div>
              ) : null}
            </div>
            {timesError ? (
              <div className="notice is-error" role="alert">
                {timesError} <button className="button button-ghost" type="button" onClick={loadTimes}>Try again</button>
              </div>
            ) : !schedule ? (
              <AnimatedLoadingState compact title="Loading available times" />
            ) : (
              <div className="public-booking__times" aria-busy={isLoadingTimes}>
                <div className="public-booking__days" role="group" aria-label="Choose a day">
                  {schedule.days.map(({ date, slots, holidays }) => (
                    <button key={date} type="button" className={`public-day-chip${date === selectedDay ? " is-active" : ""}`}
                      aria-pressed={date === selectedDay} onClick={() => { setSelectedDay(date); setSelectedSlot(null); }}>
                      <span className="public-day-chip__label">{formatDay(date, { weekday: "short" })}</span>
                      <strong>{formatDay(date, { day: "numeric", month: "short" })}</strong>
                      <span className="public-day-chip__label">{holidays.length ? "Holiday" : slots.length ? `${slots.length} free` : "None free"}</span>
                    </button>
                  ))}
                </div>
                {day?.slots.length ? (
                  <div className="public-booking__slots" role="group" aria-label={`Times on ${formatDay(day.date)}`}>
                    {day.slots.map((slot) => (
                      <button key={slot.startAt} type="button" disabled={isLoadingTimes}
                        className={`public-slot${selectedSlot?.startAt === slot.startAt ? " is-selected" : ""}`}
                        aria-pressed={selectedSlot?.startAt === slot.startAt} onClick={() => setSelectedSlot(slot)}>
                        {minutesToTime(slot.minute)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="muted">{day?.holidays.length ? `Closed: ${day.holidays.join(" • ")}.` : "No free times on this day."}</p>
                )}
              </div>
            )}
          </section>

          <div className="public-booking__grid">
            <label className="form-field"><span>Name</span>
              <input className="input" type="text" maxLength={200} autoComplete="name" value={form.name} onChange={update("name")} placeholder="Your name" required />
            </label>
            <label className="form-field"><span>Email</span>
              <input className="input" type="email" maxLength={254} autoComplete="email" value={form.email} onChange={update("email")} placeholder="you@email.com" required />
            </label>
            <label className="form-field"><span>Service (optional)</span>
              <input className="input" type="text" maxLength={300} value={form.service} onChange={update("service")} placeholder="Consultation" />
            </label>
            <SelectField fieldClassName="form-field" label="Preferred meeting platform" value={form.meetingPlatform} onChange={update("meetingPlatform")} required>
              {Object.entries(PLATFORMS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SelectField>
          </div>
          <label className="form-field"><span>Notes (optional)</span>
            <textarea className="input" maxLength={2000} value={form.notes} onChange={update("notes")} placeholder="Share any details or questions." />
          </label>
          <label className="public-booking__honeypot" aria-hidden="true"><span>Company</span>
            <input type="text" tabIndex={-1} autoComplete="off" value={form.company} onChange={update("company")} />
          </label>

          {status.message ? <div className={`notice is-${status.tone}`} role="alert">{status.message}</div> : null}
          <div className="public-booking__actions">
            <span className="muted" aria-live="polite">
              {selectedSlot ? `${formatInTimezone(selectedSlot.startAt, schedule.timezone)}, ${duration} minutes` : "Choose a time"}
            </span>
            <button className="button button-primary" type="submit" disabled={!isReady}>
              {isSubmitting ? "Booking" : "Confirm appointment"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

export default PublicBooking;
