import { useEffect, useState } from "react";
import { ERPConfirmDialog, StatusPill, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import { staffDateTime } from "../lib/staffDates.js";
import { emailLabel, emailTone } from "../lib/emailStatus.js";

// Email the enquiry contact about unresolved credit. Staff press send and
// confirm; nothing sends it automatically. Only Owners and Superadmins.
export default function CreditEmail({ api, session, reference, credit, refreshKey, disabled = false }) {
  const { pushToast } = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [confirming, setConfirming] = useState(null);
  const [sending, setSending] = useState(false);
  const endpoint = `/api/agent/travel-plans/${reference}/overpayment-notices`;
  useEffect(() => {
    let active = true;
    setFailed(false);
    api.get(endpoint, { responseMode: "data" })
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) { setData(null); setFailed(true); } });
    return () => { active = false; };
  }, [api, endpoint, refresh, refreshKey]);

  async function send() {
    if (sending || !confirming) return;
    setSending(true);
    try {
      // The key is kept for the open dialog, so a retried click never sends twice.
      await api.post(endpoint, { responseMode: "data", json: { idempotencyKey: confirming.key }, headers: { "X-CSRF-Token": session.csrfToken } });
      setConfirming(null);
      pushToast({ tone: "success", title: "Credit email sent" });
    } catch (error) {
      setConfirming(null);
      pushToast({ tone: "error", title: "Credit email not sent", message: error.message });
    } finally {
      setSending(false);
      setRefresh(value => value + 1);
    }
  }

  if (failed) return <p className="workspace-caption">Credit emails could not load.</p>;
  if (!data) return null;
  const last = data.items[0];
  const recipient = data.recipient ? (data.recipient.name ? `${data.recipient.name} (${data.recipient.email})` : data.recipient.email) : null;
  return <div className="travel-plan-credit-email">
    <Button type="button" variant="secondary" disabled={disabled || sending || !data.canSend} onClick={() => setConfirming({ key: crypto.randomUUID() })}>Send credit email</Button>
    {!data.canSend && data.unavailableReason && <p className="workspace-caption">{data.unavailableReason}</p>}
    {last && <p className="workspace-caption">
      {last.deliveryStatus === "cancelled" ? "Last email not sent: the credit changed before it went." : `Last emailed ${staffDateTime(last.sentAt)} by ${last.sentBy}.`}
      {last.emailStatus && last.deliveryStatus !== "cancelled" && <> <StatusPill tone={emailTone(last.emailStatus)}>{emailLabel[last.emailStatus] || last.emailStatus}</StatusPill></>}
    </p>}
    <ERPConfirmDialog open={Boolean(confirming)} title="Email the client about this credit?"
      message={`${recipient || "The enquiry contact"} gets an email saying ${credit} was paid above the planning fee, and asking whether they want a refund or credit.`}
      confirmLabel="Send credit email" confirmTone="primary" loading={sending}
      onCancel={() => { if (!sending) setConfirming(null); }} onConfirm={send}/>
  </div>;
}
