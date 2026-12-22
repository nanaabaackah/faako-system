import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPConfirmDialog, InlineNotice, StatusPill, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import { Stars } from "./FeedbackReviews.jsx";

const statusLabels = { scheduled: ["Scheduled", "neutral"], sent: ["Awaiting reply", "info"], submitted: ["Received", "success"], expired: ["Expired", "neutral"], cancelled: ["Cancelled", "neutral"] };

// Feedback for one trip: who was asked, who answered, and who can still be
// asked. Owners can mark the trip cancelled so no feedback email goes out.
export default function TravelPlanFeedbackPanel({ api, session, record }) {
  const permissions = session.user.permissions || [];
  const canWrite = permissions.includes("feedback.write"), canCancel = permissions.includes("plans.approve");
  const { pushToast } = useToast();
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const base = "/api/agent/feedback/plans/" + record.id;
  useEffect(() => {
    let active = true;
    api.get(base, { responseMode: "data" })
      .then(data => { if (active) setState({ loading: false, error: "", data }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message || "Feedback could not be loaded.", data: null }); });
    return () => { active = false; };
  }, [api, base, revision]);
  const post = async (name, path, json, success) => {
    if (busy) return;
    setBusy(name);
    try {
      await api.post(base + path, { headers: { "X-CSRF-Token": session.csrfToken }, responseMode: "data", json });
      pushToast({ tone: "success", title: success });
      setRevision(value => value + 1);
    } catch (error) { pushToast({ tone: "error", title: "Action unsuccessful", message: error.message }); }
    finally { setBusy(""); setConfirmCancel(false); }
  };
  if (state.loading) return <section className="travel-plan-editor-panel feedback-plan-panel"><AnimatedLoadingState layout="list" count={2} title="Loading feedback" message={null}/></section>;
  if (state.error) return <section className="travel-plan-editor-panel feedback-plan-panel"><InlineNotice tone="danger" title="Feedback unavailable" message={state.error}/></section>;
  const { requests, notRequested, tripFinished, cancelled } = state.data;
  return <section className="travel-plan-editor-panel feedback-plan-panel" aria-labelledby={"feedback-plan-" + record.reference}>
    <div className="feedback-workspace__heading">
      <h3 id={"feedback-plan-" + record.reference}>Traveller feedback</h3>
      {cancelled && <StatusPill tone="neutral">Trip cancelled</StatusPill>}
    </div>
    {!tripFinished && !cancelled && <p className="feedback-empty">Feedback requests go out after the trip ends.</p>}
    {requests.length > 0 && <ul className="feedback-timeline">{requests.map(item => <li key={item.id}>
      <strong>{item.recipientName || item.recipientEmail}</strong>
      <span>{item.response ? <Stars rating={item.response.rating}/> : <StatusPill tone={statusLabels[item.status][1]}>{statusLabels[item.status][0]}</StatusPill>}</span>
      {item.response?.review && <p>{item.response.review}</p>}
    </li>)}</ul>}
    {canWrite && tripFinished && !cancelled && notRequested.length > 0 && <ul className="feedback-timeline">{notRequested.map(person => <li key={person.email}>
      <strong>{person.name || person.email}</strong>
      <div className="twe-admin-toolbar"><Button type="button" disabled={Boolean(busy)} loading={busy === person.email} loadingLabel="Sending…"
        onClick={() => void post(person.email, "/send", { email: person.email }, "Feedback request sent")}>Send feedback request</Button></div>
    </li>)}</ul>}
    {canCancel && <div className="twe-admin-toolbar">
      {cancelled
        ? <Button type="button" variant="ghost" icon="refresh" disabled={Boolean(busy)} loading={busy === "restore"} onClick={() => void post("restore", "/cancelled", { cancelled: false }, "Trip restored")}>Restore trip</Button>
        : <Button type="button" variant="ghost" icon="close" disabled={Boolean(busy)} onClick={() => setConfirmCancel(true)}>Mark trip cancelled</Button>}
    </div>}
    <ERPConfirmDialog open={confirmCancel} title="Mark this trip as cancelled?" message="Pending feedback requests stop and no new ones are sent. Answers already received are kept."
      confirmLabel="Mark trip cancelled" onCancel={() => setConfirmCancel(false)} onConfirm={() => void post("cancel", "/cancelled", { cancelled: true }, "Trip marked cancelled")}/>
  </section>;
}
