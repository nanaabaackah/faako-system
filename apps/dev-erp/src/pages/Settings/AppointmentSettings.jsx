import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ErpPanel } from "@faako/ui";
import { apiGet } from "../../api/client";
import BookingSettings from "../Bookings/BookingSettings";
import "../Bookings/Bookings.css";

export default function AppointmentSettings() {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    apiGet("/api/bookings/settings", { fallbackMessage: "Unable to load appointment settings" })
      .then((payload) => { if (active) setSettings(payload); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, []);

  return (
    <section className="page">
      <header className="page-header"><div><h1>Appointments</h1></div></header>
      {error ? <ERPNotice tone="error" title="Settings unavailable" message={error} /> : null}
      {!settings && !error ? <AnimatedLoadingState compact className="panel" title="Loading settings" message="" /> : null}
      {settings ? (
        <ErpPanel>
          <BookingSettings settings={settings} onSettingsChange={(saved) => setSettings((current) => ({ ...current, ...saved }))} />
        </ErpPanel>
      ) : null}
    </section>
  );
}
