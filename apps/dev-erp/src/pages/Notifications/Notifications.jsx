import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction, ErpPanel, ErpPanelHeader } from "@faako/ui";
import { apiGet } from "../../api/client";
import { NotificationContext } from "../../components/notificationContext";
import NotificationInbox from "../../components/NotificationInbox";
import { readStoredSessionUser } from "../../utils/authSession";
import { formatDateTime } from "../../utils/formatters";

const KINDS = {
  ACCOUNT_INVITATION: "Account invitation",
  APPOINTMENT_REMINDER: "Appointment reminder",
  EXPENSE_REMINDER: "Expense reminder",
  INVOICE: "Invoice",
  MEETING_LINK: "Meeting link",
  PASSWORD_RESET: "Password reset",
  PAYMENT_RECEIPT: "Payment receipt",
  PROPOSAL: "Proposal",
  PROPOSAL_ACCEPTED: "Proposal accepted",
  QUOTATION: "Quotation",
  RENT_RECEIPT: "Rent receipt",
  RENT_SUMMARY: "Rent summary",
  SERVICE_ALERT: "Service alert",
  WEEKLY_REPORT: "Weekly report",
};

/** Emails Dev ERP has handed to the email provider. */
const DeliveryHistory = () => {
  const [rows, setRows] = useState(null);
  const [nextBeforeId, setNextBeforeId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (beforeId) => {
    setLoading(true);
    setError("");
    try {
      const payload = await apiGet(`/api/reports/email-deliveries${beforeId ? `?beforeId=${beforeId}` : ""}`, { fallbackMessage: "Unable to load sent emails" });
      setRows((current) => (beforeId ? [...(current ?? []), ...payload.deliveries] : payload.deliveries));
      setNextBeforeId(payload.nextBeforeId);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <ErpPanel>
      <ErpPanelHeader title="Sent emails" actions={<ERPSecondaryAction size="sm" disabled={loading} onClick={() => void load()}>Refresh</ERPSecondaryAction>} />
      <p className="muted">&quot;Sent&quot; means the email provider accepted it. It does not confirm that it reached the inbox.</p>
      {error ? <ERPNotice compact tone="error" title="Sent emails unavailable" message={error} /> : null}
      {!rows && !error ? <AnimatedLoadingState compact title="Loading sent emails" message="" /> : null}
      {rows && !rows.length ? <p className="muted">No emails recorded yet.</p> : null}
      {rows?.length ? (
        <ul className="delivery-list">
          {rows.map((row) => (
            <li key={row.id}>
              <span className="delivery-list__copy">
                <strong>{KINDS[row.kind] ?? "Email"}</strong>
                <span className="muted">{row.recipients.join(", ")}</span>
              </span>
              <span className="muted">{formatDateTime(row.createdAt)}</span>
              <span className={`status-pill ${row.status === "SENT" ? "is-success" : "is-danger"}`}>{row.status === "SENT" ? "Sent" : "Failed"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {nextBeforeId ? <ERPSecondaryAction loading={loading} onClick={() => void load(nextBeforeId)}>Load more</ERPSecondaryAction> : null}
    </ErpPanel>
  );
};

export default function Notifications() {
  const inbox = useContext(NotificationContext);
  const navigate = useNavigate();
  const user = useMemo(() => readStoredSessionUser(), []);
  return (
    <section className="page">
      <header className="page-header"><div><h1>Notifications</h1></div></header>
      <ErpPanel>
        <ErpPanelHeader title="Inbox" />
        {inbox ? <NotificationInbox {...inbox} onNavigate={navigate} /> : null}
      </ErpPanel>
      {user?.role?.name === "Admin" ? <DeliveryHistory /> : null}
    </section>
  );
}
