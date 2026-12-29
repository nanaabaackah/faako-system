import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPConfirmDialog, InlineNotice, StatusPill, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import { staffDate, staffDateTime } from "../lib/staffDates.js";

const emailLabel = { queued: "Queued", sent: "Sent", delivered: "Delivered", delayed: "Delayed", bounced: "Bounced", failed: "Failed", suppressed: "Not sent", complained: "Marked as spam" };
const emailTone = value => value === "delivered" ? "success" : ["failed", "bounced", "complained", "suppressed"].includes(value) ? "danger" : "neutral";

// What happened to each link. Only the newest one opens.
function linkState(item, completedAt) {
  if (item.deliveryStatus === "cancelled") return "Not sent: replaced by a later send";
  if (item.deliveryStatus === "failed") return "Not sent";
  if (item.current) return `Link works until ${staffDate(item.linkExpiresAt)}`;
  if (completedAt) return "Link closed: questionnaire completed";
  if (Date.parse(item.linkExpiresAt) <= Date.now()) return "Link expired";
  return "Link replaced by a later send";
}

// Send or resend the private questionnaire link to the traveller.
export default function QuestionnaireInvitations({ api, session, enquiry, disabled = false, onSent }) {
  const { pushToast } = useToast();
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  const [refresh, setRefresh] = useState(0);
  const [confirming, setConfirming] = useState(null);
  const [sending, setSending] = useState(false);
  const canWrite = session.user.permissions?.includes("enquiries.write");

  useEffect(() => {
    let active = true;
    setState({ data: null, loading: true, error: "" });
    api.get(`/api/agent/inquiries/${enquiry.id}/questionnaire-invitations`, { responseMode: "data" })
      .then(data => { if (active) setState({ data, loading: false, error: "" }); })
      .catch(() => { if (active) setState({ data: null, loading: false, error: "Questionnaire sends could not load." }); });
    return () => { active = false; };
  }, [api, enquiry.id, enquiry.version, refresh]);

  async function send() {
    if (sending || !confirming) return;
    setSending(true);
    try {
      // The key is kept for the open dialog, so a retried click never sends twice.
      await api.post(`/api/agent/inquiries/${enquiry.id}/questionnaire-invitations`, {
        responseMode: "data", json: { idempotencyKey: confirming.key }, headers: { "X-CSRF-Token": session.csrfToken },
      });
      setConfirming(null);
      pushToast({ tone: "success", title: "Questionnaire sent" });
      onSent?.();
    } catch (err) {
      setConfirming(null);
      pushToast({ tone: "error", title: "Questionnaire not sent", message: err.message });
    } finally {
      setSending(false);
      setRefresh(value => value + 1);
    }
  }

  const data = state.data;
  const resend = Boolean(data?.items.some(item => item.deliveryStatus !== "cancelled" && item.deliveryStatus !== "failed"));
  return (
    <section className="workspace-panel questionnaire-invitations" aria-labelledby="questionnaire-invitations-heading">
      <header className="questionnaire-invitations__header">
        <h4 id="questionnaire-invitations-heading">Questionnaire</h4>
        {data && <StatusPill tone={data.completedAt ? "success" : "warning"}>{data.completedAt ? "Completed" : "Not completed"}</StatusPill>}
      </header>
      {state.loading && <AnimatedLoadingState layout="list" count={2} title="Loading questionnaire sends"/>}
      {state.error && <InlineNotice tone="danger" title="Questionnaire unavailable" message={state.error} dismissible={false}/>}
      {data && <>
        {data.completedAt && <p className="workspace-caption">Completed {staffDateTime(data.completedAt)}</p>}
        {canWrite && !data.completedAt && <div className="questionnaire-invitations__action">
          <Button type="button" variant={resend ? "secondary" : "primary"} disabled={disabled || sending || !data.canSend}
            onClick={() => setConfirming({ key: crypto.randomUUID() })}>{resend ? "Resend questionnaire" : "Send questionnaire"}</Button>
          {!data.canSend && data.unavailableReason && <p className="workspace-caption">{data.unavailableReason}</p>}
        </div>}
        {data.items.length === 0
          ? <p className="workspace-caption">Not sent yet.</p>
          : <ol className="enquiry-revision-list questionnaire-invitations__list">{data.items.map(item => <li key={item.id}>
            <div><strong>Sent by {item.sentBy}</strong><time dateTime={item.sentAt}>{staffDateTime(item.sentAt)}</time></div>
            <div className="questionnaire-invitations__meta">
              <span>{linkState(item, data.completedAt)}</span>
              {item.emailStatus && item.deliveryStatus !== "cancelled" && <StatusPill tone={emailTone(item.emailStatus)}>{emailLabel[item.emailStatus] || item.emailStatus}</StatusPill>}
            </div>
          </li>)}</ol>}
      </>}
      <ERPConfirmDialog open={Boolean(confirming)}
        title={resend ? "Resend the questionnaire?" : "Send the questionnaire?"}
        message={`${enquiry.contact?.email || "The traveller"} gets a private link that works for 14 days.${resend ? " Earlier links stop working." : ""}`}
        confirmLabel={resend ? "Resend questionnaire" : "Send questionnaire"}
        loading={sending}
        onCancel={() => { if (!sending) setConfirming(null); }} onConfirm={send}/>
    </section>
  );
}
