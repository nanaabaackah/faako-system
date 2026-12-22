import { useCallback, useEffect, useState } from "react";
import { AnimatedLoadingState, Checkbox, ERPNotice, ERPPrimaryAction, ERPSecondaryAction, SelectField } from "@faako/ui";
import { apiGet, apiPost } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import ClientFormModal from "./ClientFormModal";
import { RECORD_TYPES } from "./clientPresentation";
import "./Clients.css";

const keyOf = (record) => `${record.type}-${record.id}`;

function MatchGroup({ group, clients, onLink, onCreate }) {
  const [skipped, setSkipped] = useState(() => new Set());
  const [clientId, setClientId] = useState(String(group.matchingClient?.id ?? ""));
  const [saving, setSaving] = useState(false);
  const chosen = group.records.filter((record) => !skipped.has(keyOf(record)));
  const toggle = (record) => setSkipped((current) => {
    const next = new Set(current);
    if (!next.delete(keyOf(record))) next.add(keyOf(record));
    return next;
  });
  const links = chosen.map(({ type, id }) => ({ type, id }));

  return (
    <article className="panel">
      <div className="panel-header"><h3>{group.name}</h3></div>
      {group.needsReview ? <ERPNotice compact tone="warning" title="More than one email address" message={`Check these are the same client: ${group.emails.join(", ")}.`} /> : null}
      {group.sameEmailClients.length ? <p className="muted">Same email address as {group.sameEmailClients.map(({ name }) => name).join(", ")}. This may be a different client.</p> : null}
      <ul className="clients-match-records">
        {group.records.map((record) => (
          <li key={keyOf(record)}>
            <Checkbox checked={!skipped.has(keyOf(record))} onChange={() => toggle(record)} label={`${RECORD_TYPES[record.type].one}: ${record.label}`} />
            {record.email ? <span className="muted">{record.email}</span> : null}
          </li>
        ))}
      </ul>
      <div className="clients-match-actions">
        {clients.length ? (
          <SelectField fieldClassName="form-field" label="Existing client" value={clientId} onChange={(event) => setClientId(event.target.value)}>
            <option value="">Choose a client</option>
            {clients.map((client) => <option key={client.id} value={String(client.id)}>{client.name}</option>)}
          </SelectField>
        ) : null}
        <div className="header-actions">
          {clientId ? (
            <ERPPrimaryAction loading={saving} loadingLabel="Linking" disabled={!chosen.length} onClick={async () => {
              setSaving(true);
              await onLink(clientId, links);
              setSaving(false);
            }}>Link {chosen.length} {chosen.length === 1 ? "record" : "records"}</ERPPrimaryAction>
          ) : null}
          {!group.matchingClient ? <ERPSecondaryAction disabled={!chosen.length} onClick={() => onCreate({ name: group.name, email: group.emails.length === 1 ? group.emails[0] : "", links })}>Create client</ERPSecondaryAction> : null}
        </div>
      </div>
    </article>
  );
}

export default function ClientMatches() {
  const [groups, setGroups] = useState(null);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(null);
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({ id: "client-matches", feedback: status, setFeedback: setStatus });

  const load = useCallback(async () => {
    setError("");
    try {
      const [suggestions, list] = await Promise.all([
        apiGet("/api/clients/suggestions", { fallbackMessage: "Unable to load records" }),
        apiGet("/api/clients", { fallbackMessage: "Unable to load clients" }),
      ]);
      setGroups(suggestions?.groups ?? []);
      setClients(list?.clients ?? []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const link = async (clientId, links) => {
    try {
      const { linked } = await apiPost(`/api/clients/${clientId}/links`, { links }, { fallbackMessage: "Unable to link these records" });
      setStatus({ tone: "success", message: `Linked ${linked} ${linked === 1 ? "record" : "records"}.` });
      await load();
    } catch (linkError) {
      setStatus({ tone: "error", message: linkError.message });
    }
  };

  return (
    <section className="page clients-page">
      <header className="page-header"><div><h1>Match records</h1><p className="muted">Records with no client yet, grouped by the name on them. Nothing is linked until you confirm.</p></div></header>
      {error ? <ERPNotice tone="error" title="Records unavailable" message={error} actions={<ERPSecondaryAction size="sm" onClick={() => void load()}>Retry</ERPSecondaryAction>} /> : null}
      {!groups && !error ? <AnimatedLoadingState compact className="panel" title="Loading records" message="" /> : null}
      {groups && !groups.length ? <p className="muted">Every record with a client name is linked.</p> : null}
      {groups?.map((group) => (
        <MatchGroup key={`${group.name}-${group.records.length}`} group={group} clients={clients} onLink={link} onCreate={setCreating} />
      ))}
      {creating ? <ClientFormModal initial={creating} title="Create client" onClose={() => setCreating(null)} onSave={async (form) => {
        const { client, linked } = await apiPost("/api/clients", { ...form, links: creating.links }, { fallbackMessage: "Unable to create this client" });
        setCreating(null);
        setStatus({ tone: "success", message: `Created ${client.name} and linked ${linked} ${linked === 1 ? "record" : "records"}.` });
        await load();
      }} /> : null}
    </section>
  );
}
