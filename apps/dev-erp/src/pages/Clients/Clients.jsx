import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatedLoadingState, ERPNotice, ERPPrimaryAction, ERPSecondaryAction } from "@faako/ui";
import { apiGet, apiPost } from "../../api/client";
import ClientFormModal from "./ClientFormModal";
import { formatOutstanding } from "./clientPresentation";
import "./Clients.css";

export default function Clients() {
  const navigate = useNavigate();
  const [clients, setClients] = useState(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const payload = await apiGet(`/api/clients?archived=${archived}`, { fallbackMessage: "Unable to load clients" });
      setClients(Array.isArray(payload?.clients) ? payload.clients : []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [archived]);
  useEffect(() => { void load(); }, [load]);

  const term = search.trim().toLowerCase();
  const visible = (clients ?? []).filter((client) =>
    [client.name, client.contactName, client.email, client.phone].some((value) => value?.toLowerCase().includes(term)));

  return (
    <section className="page clients-page">
      <header className="page-header">
        <h1>Clients</h1>
        <div className="header-actions"><ERPPrimaryAction onClick={() => setAdding(true)}>Add client</ERPPrimaryAction></div>
      </header>
      {error ? <ERPNotice tone="error" title="Clients unavailable" message={error} actions={<ERPSecondaryAction size="sm" onClick={() => void load()}>Retry</ERPSecondaryAction>} /> : null}
      <article className="panel">
        <div className="clients-toolbar">
          <input className="input" type="search" aria-label="Search clients" placeholder="Search clients" value={search} onChange={(event) => setSearch(event.target.value)} />
          <ERPSecondaryAction aria-pressed={archived} onClick={() => { setClients(null); setArchived((value) => !value); }}>{archived ? "Show active" : "Show archived"}</ERPSecondaryAction>
        </div>
        {!clients && !error ? <AnimatedLoadingState compact title="Loading clients" message="" /> : null}
        {clients && !visible.length ? (
          <p className="muted">
            {term ? `No client matches "${search.trim()}".` : archived ? "No archived clients." : <>No clients yet. Add one, or <Link className="clients-inline-link" to="/clients/match">create them from your existing records</Link>.</>}
          </p>
        ) : null}
        {visible.length ? (
          <ul className="clients-list">
            {visible.map((client) => (
              <li key={client.id}>
                <Link to={`/clients/${client.id}`}>
                  <span className="clients-list__name"><strong>{client.name}</strong><span className="muted">{[client.contactName, client.email].filter(Boolean).join(" · ") || "No contact details"}</span></span>
                  <span className="clients-list__owed">{formatOutstanding(client.balances)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </article>
      {adding ? <ClientFormModal onClose={() => setAdding(false)} onSave={async (form) => {
        const { client } = await apiPost("/api/clients", form, { fallbackMessage: "Unable to add this client" });
        navigate(`/clients/${client.id}`);
      }} /> : null}
    </section>
  );
}
