import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction } from "@faako/ui";
import { apiDelete, apiGet, apiPatch } from "../../api/client";
import { useConfirm } from "../../hooks/useConfirm";
import { useTransientToast } from "../../hooks/useTransientToast";
import { formatStatusLabel } from "../../utils/status";
import ClientFormModal from "./ClientFormModal";
import { RECORD_TYPES, formatMoney } from "./clientPresentation";
import "./Clients.css";

const formatDay = (value) => (value ? new Date(value).toLocaleDateString() : null);

export default function ClientDetail() {
  const { clientId } = useParams();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({ id: "client-detail", feedback: status, setFeedback: setStatus });

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await apiGet(`/api/clients/${clientId}`, { fallbackMessage: "Unable to load this client" }));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [clientId]);
  useEffect(() => { setData(null); void load(); }, [load]);

  const run = async (key, action, message) => {
    setBusy(key);
    try {
      await action();
      await load();
      setStatus({ tone: "success", message });
    } catch (actionError) {
      setStatus({ tone: "error", message: actionError.message });
    } finally {
      setBusy("");
    }
  };

  if (error) return <section className="page"><ERPNotice tone="error" title="Client unavailable" message={error} actions={<ERPSecondaryAction size="sm" onClick={() => void load()}>Retry</ERPSecondaryAction>} /></section>;
  if (!data) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading client" message="" className="dev-erp-page-skeleton" />;
  const { client, records, balances } = data;
  const emptyTypes = Object.keys(records).filter((type) => !records[type].length).map((type) => RECORD_TYPES[type].many.toLowerCase());
  const isArchived = Boolean(client.archivedAt);
  const details = [["Contact", client.contactName], ["Email", client.email], ["Phone", client.phone], ["Address", client.address], ["Notes", client.notes]].filter(([, value]) => value);

  const toggleArchive = async () => {
    if (!isArchived && !(await confirm({ title: `Archive ${client.name}?`, message: "The client leaves the list. Their projects, invoices and other records are not affected.", confirmLabel: "Archive" }))) return;
    await run("archive", () => apiPatch(`/api/clients/${client.id}`, { archived: !isArchived }), isArchived ? "Client restored." : "Client archived.");
  };
  const unlink = async (type, record) => {
    if (!(await confirm({ title: `Unlink ${record.title}?`, message: `It will no longer appear under ${client.name}. The record itself is kept.`, confirmLabel: "Unlink" }))) return;
    await run(`${type}-${record.id}`, () => apiDelete(`/api/clients/${client.id}/links/${type}/${record.id}`), "Record unlinked.");
  };

  return (
    <section className="page clients-page">
      <header className="page-header">
        <div><h1>{client.name}</h1>{isArchived ? <span className="status-pill">Archived</span> : null}</div>
        <div className="header-actions">
          <ERPSecondaryAction onClick={() => setEditing(true)}>Edit</ERPSecondaryAction>
          <ERPSecondaryAction loading={busy === "archive"} onClick={() => void toggleArchive()}>{isArchived ? "Restore" : "Archive"}</ERPSecondaryAction>
        </div>
      </header>

      {balances?.length ? (
        <div className="panel-grid clients-balances">
          {balances.flatMap(({ currency, outstanding, paid, invoiced }) => [
            ["Outstanding", outstanding], ["Paid", paid], ["Invoiced", invoiced],
          ].map(([label, amount]) => (
            <article className="panel metric-card" key={`${currency}-${label}`}>
              <span className="kpi-label">{label}</span>
              <div className="kpi-value">{formatMoney(amount, currency)}</div>
            </article>
          )))}
        </div>
      ) : null}

      <article className="panel">
        <div className="panel-header"><h3>Details</h3></div>
        {details.length ? <dl className="clients-details">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p className="muted">No contact details yet.</p>}
      </article>

      {Object.entries(records).filter(([, rows]) => rows.length).map(([type, rows]) => (
        <article className="panel" key={type}>
          <div className="panel-header"><h3>{RECORD_TYPES[type].many}</h3></div>
          <ul className="clients-records">
              {rows.map((record) => (
                <li key={record.id}>
                  <Link to={RECORD_TYPES[type].to(record)}>
                    <strong>{record.title}</strong>
                    <span className="muted">{[formatStatusLabel(record.status), formatDay(record.date)].filter(Boolean).join(" · ")}</span>
                  </Link>
                  {record.total !== undefined ? (
                    <span className="clients-records__amount">
                      {formatMoney(record.total, record.currency)}
                      {record.balanceDue > 0 ? <span className="muted">{formatMoney(record.balanceDue, record.currency)} owed</span> : null}
                    </span>
                  ) : null}
                  <ERPSecondaryAction size="sm" loading={busy === `${type}-${record.id}`} aria-label={`Unlink ${record.title}`} onClick={() => void unlink(type, record)}>Unlink</ERPSecondaryAction>
                </li>
              ))}
          </ul>
        </article>
      ))}
      {emptyTypes.length ? <p className="muted">Nothing linked yet for: {emptyTypes.join(", ")}.</p> : null}

      {editing ? <ClientFormModal client={client} onClose={() => setEditing(false)} onSave={async (form) => {
        await apiPatch(`/api/clients/${client.id}`, form, { fallbackMessage: "Unable to save this client" });
        setEditing(false);
        setStatus({ tone: "success", message: "Client saved. Invoices already issued keep their own details." });
        await load();
      }} /> : null}
    </section>
  );
}
