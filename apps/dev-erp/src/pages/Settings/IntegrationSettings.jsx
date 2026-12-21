import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ErpPanel } from "@faako/ui";
import { apiGet } from "../../api/client";

export default function IntegrationSettings() {
  const [integrations, setIntegrations] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    apiGet("/api/settings/integrations", { fallbackMessage: "Unable to load integrations" })
      .then((payload) => { if (active) setIntegrations(payload.integrations); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, []);

  return (
    <section className="page">
      <header className="page-header"><div><h1>Integrations</h1></div></header>
      {error ? <ERPNotice tone="error" title="Integrations unavailable" message={error} /> : null}
      {!integrations && !error ? <AnimatedLoadingState compact className="panel" title="Loading integrations" message="" /> : null}
      {integrations ? (
        <ErpPanel>
          <p className="muted">Keys are kept on the server and never shown here. Trello is connected from a project; the others are set up where Dev ERP is hosted.</p>
          <dl className="retention-summary">
            {integrations.map(({ key, label, purpose, connected }) => (
              <div key={key}>
                <dt>{label}: {purpose.toLowerCase()}</dt>
                <dd><span className={`status-pill ${connected ? "is-success" : ""}`}>{connected ? "Set up" : "Not set up"}</span></dd>
              </div>
            ))}
          </dl>
        </ErpPanel>
      ) : null}
    </section>
  );
}
