import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, Checkbox, DateField, ERPConfirmDialog, ERPModal, InlineNotice, SelectField, StatusPill, Switch, TextareaField, TextField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import DestinationsField from "./DestinationsField.jsx";
import { destinationsHeadline } from "@faako/validation";
import ActivityList from "./ActivityList.jsx";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import TravelCurrencyField from "./TravelCurrencyField.jsx";
import PackDeliveryPanel from "./PackDeliveryPanel.jsx";
import TravelPlanFeedbackPanel from "./TravelPlanFeedbackPanel.jsx";
import TripCloseoutPanel from "./TripCloseoutPanel.jsx";
import { tripLifecycleChip } from "../lib/tripLifecycle.js";
import { AnonymisedNotice, RetentionHold } from "./DataRetention.jsx";
import CommunicationHistory from "./CommunicationHistory.jsx";
import BookingAttachments from "./BookingAttachments.jsx";
import TravelPlanSectionEditor, { FactList, StringList } from "./TravelPlanSectionEditor.jsx";
import TravelPlanPhotoPicker from "./TravelPlanPhotoPicker.jsx";
import LoadBoundary from "./LoadBoundary.jsx";
import PreviewModal from "./PreviewModal.jsx";
import ConversionSummary from "./ConversionSummary.jsx";
import CreditEmail from "./CreditEmail.jsx";
import { packOutstanding } from "../../../travel-with-ease-api/src/travel-plans/conversion.js";
import { createDraftAutosave } from "../lib/draft-autosave.js";
import { createTravelPlanSection, addMissingTravelPlanSections, travelPlanSectionOptionsFor, getTravelPlanLayouts, formatTravelPlanLabel as label, travelPlanStatus } from "../lib/travelPlanDraft.js";
import { ghanaToday, staffDate, staffDateTime } from "../lib/staffDates.js";

// Loaded on demand: the shared client document and its ticket animation are
// only needed when staff open a preview.
const TravelPlanPreview = lazy(() => import("./TravelPlanPreview.jsx"));


function renewIds(value) {
  if (Array.isArray(value)) return value.map(renewIds);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "id" ? crypto.randomUUID() : renewIds(item)]));
}


const paymentPageSize = 25;
const paymentToday = () => ghanaToday();
const updatedDate = value => value ? staffDate(value) : null;
const paymentDigits = currency => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
function paymentAmount(value, currency) {
  if (value == null || !currency) return "—";
  return new Intl.NumberFormat("en-GH", { style: "currency", currency }).format(value / 10 ** paymentDigits(currency));
}
function paymentInput(value, currency) {
  return value == null ? "" : (value / 10 ** paymentDigits(currency)).toFixed(paymentDigits(currency));
}
function paymentMinor(value, currency) {
  const digits = paymentDigits(currency);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || (match[2]?.length || 0) > digits) throw new Error("Enter a valid amount in " + currency + ".");
  const result = Number(match[1]) * 10 ** digits + Number((match[2] || "").padEnd(digits, "0"));
  if (!Number.isSafeInteger(result) || result > 1_000_000_000_000) throw new Error("Amount exceeds the permitted limit.");
  return result;
}

function TravelPlanPaymentPanel({ api, session, reference, currency, disabled, onBusyChange, onDepositChange }) {
  const { pushToast } = useToast();
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const canManage = session.user.permissions.includes("plans.approve");
  const endpoint = "/api/agent/travel-plans/" + reference;
  useEffect(() => {
    let active = true;
    setLoading(true); setLoadFailed(false);
    api.get(endpoint + "/payments?limit=" + paymentPageSize + "&offset=" + offset, { responseMode: "data" })
      .then(result => {
        if (!active) return;
        if (!result.history?.length && offset > 0) { setOffset(value => Math.max(0, value - paymentPageSize)); return; }
        setData(result); onDepositChange(result.depositConfirmed === true);
      })
      .catch(() => { if (active) { setLoadFailed(true); onDepositChange(false); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, endpoint, offset, refresh, onDepositChange]);
  const modalOpen = Boolean(modal);
  useEffect(() => {
    onBusyChange(modalOpen || busy);
    return () => onBusyChange(false);
  }, [modalOpen, busy, onBusyChange]);
  const open = (kind, entry = null) => {
    if (!canManage || disabled || loading || loadFailed || !data || lock.current) return;
    const code = data.currency || (/^[A-Z]{3}$/.test(currency) ? currency : "GHS");
    setModal({ kind, entry, version: data.version, operationId: crypto.randomUUID(), currency: code,
      fee: paymentInput(data.feeMinor, code), deposit: paymentInput(data.depositMinor, code),
      amount: kind === "refund" ? paymentInput(data.overpaidMinor, code) : "", receivedDate: paymentToday(), paymentReference: "", note: "", reason: "", confirmOverpayment: false });
  };
  const change = (field, value) => setModal(current => ({ ...current, [field]: value, operationId: crypto.randomUUID() }));
  const submit = async event => {
    event.preventDefault();
    if (!modal || lock.current || !canManage || disabled) return;
    lock.current = true; setBusy(true);
    try {
      const common = { operationId: modal.operationId, expectedVersion: modal.version };
      let route, json;
      if (modal.kind === "terms") {
        if (!/^[A-Z]{3}$/.test(modal.currency)) throw new Error("Enter a three-letter currency code.");
        const feeMinor = paymentMinor(modal.fee, modal.currency), depositMinor = paymentMinor(modal.deposit, modal.currency);
        if (depositMinor > feeMinor) throw new Error("The deposit cannot be more than the planning fee.");
        const belowPaid = feeMinor < data.paidMinor;
        if (belowPaid && (!modal.confirmOverpayment || !modal.reason.trim())) throw new Error("Confirm the credit and give a reason for the lower fee.");
        route = "payment-terms";
        json = { ...common, currency: modal.currency, feeMinor, depositMinor, ...(belowPaid ? { reason: modal.reason.trim(), confirmOverpayment: true } : {}) };
      } else if (modal.kind === "payment") {
        const amountMinor = paymentMinor(modal.amount, modal.currency);
        if (!amountMinor) throw new Error("Enter the amount received.");
        const over = amountMinor > data.balanceMinor;
        if (over && (!modal.confirmOverpayment || !modal.note.trim())) throw new Error("Confirm the overpayment and add a note.");
        route = "payments";
        json = { ...common, amountMinor, receivedDate: modal.receivedDate, paymentReference: modal.paymentReference.trim() || null, note: modal.note.trim() || null, ...(over ? { confirmOverpayment: true } : {}) };
      } else if (modal.kind === "refund") {
        const amountMinor = paymentMinor(modal.amount, modal.currency);
        if (!amountMinor || amountMinor > data.overpaidMinor) throw new Error("A refund must be more than zero and no more than the unresolved credit.");
        if (!modal.paymentReference.trim() || !modal.note.trim()) throw new Error("Enter the refund reference and a reason.");
        route = "payment-refunds";
        json = { ...common, amountMinor, receivedDate: modal.receivedDate, paymentReference: modal.paymentReference.trim(), note: modal.note.trim() };
      } else {
        if (!modal.note.trim()) throw new Error("Enter a reason for the reversal.");
        route = "payment-reversals";
        json = { ...common, paymentId: modal.entry.id, receivedDate: modal.receivedDate, note: modal.note.trim() };
      }
      const result = await api.post(endpoint + "/" + route, { responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json });
      setData(current => ({ ...current, ...result }));
      onDepositChange(result.depositConfirmed === true);
      setLoading(true); setOffset(0); setRefresh(value => value + 1); setModal(null);
      pushToast({ tone: "success", title: { terms: "Payment terms saved", payment: "Payment recorded", refund: "Refund recorded" }[modal.kind] || (modal.entry?.kind === "refund" ? "Refund reversed" : "Payment reversed") });
    } catch (error) {
      pushToast({ tone: "error", title: "Payment update unsuccessful", message: error.issues?.[0]?.message || error.message });
    } finally { lock.current = false; setBusy(false); }
  };
  // Reversing a refund gives the credit back; it uses the same dialog and route.
  const reverseLabel = modal?.entry?.kind === "refund" ? "Reverse refund" : "Reverse payment";
  const title = { terms: "Payment terms", payment: "Record payment", refund: "Record refund" }[modal?.kind] || reverseLabel;
  const unavailable = disabled || loading || loadFailed || busy;
  // Live hints while typing; the API enforces the same rules.
  const typed = value => { try { return paymentMinor(value || "", modal.currency); } catch { return null; } };
  const overBalance = modal?.kind === "payment" && data && typed(modal.amount) > data.balanceMinor;
  const belowPaid = modal?.kind === "terms" && data && typed(modal.fee) !== null && typed(modal.fee) < data.paidMinor;
  const credit = data?.overpaidMinor > 0 ? paymentAmount(data.overpaidMinor, data.currency) : null;
  return <section className="travel-plan-editor-panel" aria-labelledby="plan-payments-heading">
    <div className="travel-plan-editor-panel__title"><div><h3 id="plan-payments-heading">Payments</h3>{data && <p>{label(data.status)}</p>}</div>
      {canManage && data && <div className="travel-plan-builder__actions"><Button type="button" icon={null} variant="secondary" disabled={unavailable} onClick={() => open("terms")}>{data.version ? "Edit terms" : "Set terms"}</Button>{data.version > 0 && <Button type="button" disabled={unavailable} onClick={() => open("payment")}>Record payment</Button>}</div>}
    </div>
    {loadFailed ? <div className="travel-plan-field-list"><p role="status">Payments could not be loaded.</p><Button type="button" variant="secondary" icon={null} disabled={loading} onClick={() => setRefresh(value => value + 1)}>Retry payments</Button></div> : loading ? <AnimatedLoadingState layout="list" count={4} title="Loading payments" message={null}/> : data && <>
      {credit && <InlineNotice tone="warning" dismissible={false} title={"Unresolved credit: " + credit} message={<div className="travel-plan-credit">
        <p>The client has paid {credit} more than the planning fee. Refund it, or keep it as credit: a higher fee uses the credit first.{canManage ? "" : " Only an Owner or Superadmin can record a refund."}</p>
        {canManage && <div className="travel-plan-builder__actions"><Button type="button" disabled={unavailable} onClick={() => open("refund")}>Record refund</Button><Button type="button" variant="secondary" disabled={unavailable} onClick={() => open("terms")}>Edit terms</Button></div>}
        {canManage && <CreditEmail api={api} session={session} reference={reference} credit={credit} refreshKey={data.paidMinor + ":" + data.feeMinor} disabled={unavailable}/>}
      </div>}/>}
      <dl className="travel-plan-payment-summary">
        {[["Planning fee", data.feeMinor], ["Required deposit", data.depositMinor], ["Total paid", data.paidMinor], ["Outstanding balance", data.balanceMinor], ...(credit ? [["Credit", data.overpaidMinor]] : [])].map(([name, value]) => <div key={name}><dt>{name}</dt><dd><strong>{paymentAmount(value, data.currency)}</strong></dd></div>)}
      </dl>
      <HistoryDisclosure title="Payment history" count={data.history?.length || 0}>
        {data.history?.length ? <div className="travel-plan-field-list">{data.history.map(entry => <div className="travel-plan-item" key={entry.id}>
          <div className="travel-plan-field-list__heading"><strong>{label(entry.kind)} · {paymentAmount(entry.amount_minor, entry.currency)}</strong><span>{entry.received_date}</span></div>
          {entry.payment_reference && <small>{entry.payment_reference}</small>}{entry.note && <p className="travel-plan-section-note">{entry.note}</p>}
          {entry.reversed && <small>Reversed</small>}
          {canManage && (entry.kind === "payment" || entry.kind === "refund") && !entry.reversed && !data.history.some(item => item.reverses_id === entry.id) && <Button type="button" variant="secondary" icon={null} disabled={unavailable} onClick={() => open("reversal", entry)}>{entry.kind === "refund" ? "Reverse refund" : "Reverse payment"}</Button>}
        </div>)}</div> : <p className="travel-plan-section-note">No payments recorded.</p>}
        {(offset > 0 || data.hasMore) && <div className="travel-plan-builder__actions"><Button type="button" disabled={unavailable || !offset} onClick={() => setOffset(value => Math.max(0, value - paymentPageSize))}>Previous</Button><Button type="button" disabled={unavailable || !data.hasMore || offset + paymentPageSize > 100000} onClick={() => setOffset(value => value + paymentPageSize)}>Next</Button></div>}
      </HistoryDisclosure>
    </>}
    <ERPModal open={modalOpen} title={title} onClose={() => !lock.current && setModal(null)} closeDisabled={busy} size="md" footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={() => setModal(null)}>Cancel</Button><Button type="submit" form="travel-plan-payment-form" variant="primary" loading={busy} loadingLabel="Saving…" disabled={disabled}>{{ reversal: reverseLabel, refund: "Record refund" }[modal?.kind] || "Save"}</Button></>}>
      {modal && <form id="travel-plan-payment-form" className="travel-plan-create" onSubmit={submit}><fieldset className="travel-plan-edit-lock" disabled={busy || disabled}>
        {modal.kind === "terms" ? <>
          <TravelCurrencyField disabled={Boolean(data?.version)} value={modal.currency} onChange={event => change("currency", event.target.value)}/>
          <div className="travel-plan-editor-grid"><TextField label="Planning fee" inputMode="decimal" required value={modal.fee} onChange={event => change("fee", event.target.value)}/><TextField label="Required deposit" inputMode="decimal" required value={modal.deposit} onChange={event => change("deposit", event.target.value)}/></div>
          {belowPaid && <>
            <Checkbox label={"The client has already paid " + paymentAmount(data.paidMinor, data.currency) + ". Lower the fee and keep the difference as credit."} checked={modal.confirmOverpayment} onChange={event => change("confirmOverpayment", event.target.checked)}/>
            <TextareaField label="Reason for the lower fee" required maxLength={500} value={modal.reason} onChange={event => change("reason", event.target.value)}/>
          </>}
        </> : <>
          {modal.kind === "refund" && <p>Unresolved credit: {credit}. Record the refund once it has been paid back to the client.</p>}
          {modal.kind !== "reversal" ? <TextField label={(modal.kind === "refund" ? "Refund amount (" : "Amount (") + modal.currency + ")"} inputMode="decimal" required value={modal.amount} onChange={event => change("amount", event.target.value)}/> : <p>{modal.entry.kind === "refund" ? `Reverse the ${paymentAmount(modal.entry.amount_minor, modal.entry.currency)} refund? The credit comes back and the refund remains in the history, marked reversed.` : `Reverse ${paymentAmount(modal.entry.amount_minor, modal.entry.currency)}? The original payment remains in the history.`}</p>}
          <DateField label={{ reversal: "Reversal date", refund: "Refund date" }[modal.kind] || "Received date"} required clearable={false} max={paymentToday()} value={modal.receivedDate} onChange={event => change("receivedDate", event.target.value)}/>
          {modal.kind !== "reversal" && <TextField label={modal.kind === "refund" ? "Refund reference" : "Payment reference"} required={modal.kind === "refund"} maxLength={160} value={modal.paymentReference} onChange={event => change("paymentReference", event.target.value)}/>}
          {overBalance && <Checkbox label={"This is more than the outstanding balance of " + paymentAmount(data.balanceMinor, data.currency) + ". Record the full amount received; the extra becomes credit."} checked={modal.confirmOverpayment} onChange={event => change("confirmOverpayment", event.target.checked)}/>}
        </>}
        {modal.kind !== "terms" && <TextareaField label={modal.kind === "payment" && !overBalance ? "Note (optional)" : modal.kind === "payment" ? "Note" : "Reason"} required={modal.kind !== "payment" || overBalance} maxLength={500} value={modal.note} onChange={event => change("note", event.target.value)}/>}
      </fieldset></form>}
    </ERPModal>
  </section>;
}


// Scratch and template packs have no proposal or enquiry to show they are a
// group trip, so staff mark it here; flights then get one seat box per traveller.
function GroupTripSwitch({ api, session, reference, checked, onChange }) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);
  const toggle = async event => {
    const groupTrip = event.target.checked;
    setBusy(true);
    try {
      const result = await api.post(`/api/agent/travel-plans/${reference}/group-trip`, { responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { groupTrip } });
      onChange(result);
      pushToast({ tone: "success", title: groupTrip ? "Marked as a group trip" : "Group trip turned off" });
    } catch (error) {
      pushToast({ tone: "error", title: "Group trip not changed", message: error.message });
    } finally { setBusy(false); }
  };
  return <Switch label="Group trip" hint="Flights get one seat box per traveller. Uses the number of travellers." checked={checked} disabled={busy} onChange={toggle}/>;
}

// Client words are shown exactly as written, newest first.
function ClientFeedback({ items }) {
  if (!items?.length) return null;
  const requests = items.filter(item => item.current && item.decision === "changes_requested").length;
  return <section className="travel-plan-editor-panel" aria-labelledby="proposal-feedback-heading">
    <div className="travel-plan-editor-panel__title"><div><h3 id="proposal-feedback-heading">Client feedback</h3>{requests > 0 && <p>{requests === 1 ? "1 change request" : `${requests} change requests`}</p>}</div></div>
    <div className="travel-plan-field-list">{items.map(item => <article className="travel-plan-item" key={item.id}>
      <div className="travel-plan-field-list__heading"><strong>{item.name}</strong><span>{label(item.decision)}</span></div>
      {item.comment ? <p className="travel-plan-feedback__comment">{item.comment}</p> : item.decision !== "accepted" && <p className="travel-plan-section-note">No details were given.</p>}
      {item.option_name && <small>Preferred option: {item.option_name}</small>}
      <small>{item.email} · <time dateTime={item.decided_at}>{staffDateTime(item.decided_at)}</time> · Version {item.version}{item.current ? "" : " (earlier)"}</small>
    </article>)}</div>
  </section>;
}

function ProposalParticipantsPanel({ api, session, record, showRoster, sendAllowed = true, disabled, onBusyChange, onConvert }) {
  const { pushToast } = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState(() => Array.from({length:2}, () => ({ id:crypto.randomUUID(), name:"", email:"" })));
  const [confirm, setConfirm] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [linkAction,setLinkAction]=useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const canManage = session.user.permissions.includes("plans.approve");
  const endpoint = "/api/agent/travel-plans/" + record.reference + "/participants";
  useEffect(() => {
    let active = true;
    setLoading(true); setFailed(false); setData(null);
    api.get(endpoint, {responseMode:"data"})
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active=false; };
  }, [api, endpoint, record.version, record.status, retry]);
  // Start the roster with the client from the source enquiry.
  const enquiryId = session.user.permissions.includes("enquiries.read") ? record.source_enquiry_id : null;
  useEffect(() => {
    if (!enquiryId) return undefined;
    let active = true;
    api.get(`/api/agent/inquiries/${enquiryId}`, { responseMode: "data" }).then(enquiry => {
      const name = enquiry.contact?.name?.trim() || "", email = enquiry.contact?.email?.trim() || "";
      if (active && name && email) setRows(current => current[0].name || current[0].email ? current : [{ ...current[0], name, email }, ...current.slice(1)]);
    }).catch(() => {});
    return () => { active = false; };
  }, [api, enquiryId]);
  useEffect(() => {
    onBusyChange(busy || confirm || confirmSend || Boolean(linkAction));
    return () => onBusyChange(false);
  }, [busy, confirm, confirmSend, linkAction, onBusyChange]);
  const update = (id, field, value) => setRows(current => current.map(item => item.id === id ? {...item,[field]:value} : item));
  const submit = event => {
    event.preventDefault();
    if (!canManage || disabled || lock.current || !data || data.total || record.status !== "approved") return;
    const emails = rows.map(item => item.email.trim().toLowerCase());
    if (new Set(emails).size !== emails.length || rows.some(item => !item.name.trim() || !item.email.trim())) {
      pushToast({tone:"error",title:"Check participant details",message:"Each participant needs a name and a unique email."}); return;
    }
    setConfirm(true);
  };
  const save = async () => {
    if (lock.current || disabled || !canManage) return;
    lock.current=true; setBusy(true); setConfirm(false);
    try {
      const result=await api.post(endpoint,{responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken},json:{expectedVersion:record.version,participants:rows.map(({name,email})=>({name:name.trim(),email:email.trim()}))}});
      // Locking a roster returns the roster only; keep earlier feedback visible.
      setData(current=>({...result,feedback:current?.feedback}));
      pushToast({tone:"success",title:"Group roster locked"});
    } catch(error) {
      pushToast({tone:"error",title:"Group roster not saved",message:error.issues?.[0]?.message || error.message});
    } finally { lock.current=false; setBusy(false); }
  };
  const queueDelivery=async()=>{
    if (lock.current || disabled || !session.user.permissions.includes("plans.deliver") || !data?.deliveryEnabled) return;
    lock.current=true; setBusy(true); setConfirmSend(false);
    try {
      const result=await api.post("/api/agent/travel-plans/"+record.reference+"/send-proposal",{responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken},json:{expectedVersion:record.version}});
      pushToast({tone:"success",title:result.queued?"Proposal delivery queued":"Proposal already queued",message:result.queued?result.queued+" participant links queued.":undefined});
      setRetry(value=>value+1);
    } catch(error) { pushToast({tone:"error",title:"Proposal not queued",message:error.message}); }
    finally { lock.current=false; setBusy(false); }
  };
  const manageLink=async()=>{
    if(!linkAction || lock.current || disabled || !session.user.permissions.includes("plans.deliver"))return;
    const {action,item}=linkAction;
    lock.current=true;setBusy(true);setLinkAction(null);
    try{
      await api.post("/api/agent/travel-plans/"+record.reference+"/proposal-link",{responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken},json:{expectedVersion:record.version,participantId:item.id,shareId:item.share_id,messageId:item.message_id,action}});
      pushToast({tone:"success",title:action==="revoke"?"Link revoked":action==="regenerate"?"New link queued":"Link resend queued"});
      setRetry(value=>value+1);
    }catch(error){pushToast({tone:"error",title:"Link update unsuccessful",message:error.message});}
    finally{lock.current=false;setBusy(false);}
  };
  const canDeliver=session.user.permissions.includes("plans.deliver");
  const feedback = <ClientFeedback items={data?.feedback}/>;
  // While a draft or update is open the roster is locked away, but the requests being worked on stay visible.
  if (!showRoster) return failed ? <InlineNotice tone="danger" title="Client feedback could not be loaded" message="Reopen this proposal to try again."/> : feedback;
  return <>{feedback}<section className="travel-plan-editor-panel" aria-labelledby="proposal-participants-heading">
    <div className="travel-plan-editor-panel__title"><div><h3 id="proposal-participants-heading">Group participants</h3>{data?.total > 0 && <p>{data.accepted} of {data.total} accepted</p>}</div>{data?.allAccepted && record.status === "accepted" && canManage && <Button type="button" variant="primary" disabled={disabled || busy} onClick={onConvert}>Create travel pack</Button>}</div>
    {failed ? <div className="travel-plan-field-list"><p>Participants could not be loaded.</p><Button type="button" variant="secondary" onClick={()=>setRetry(value=>value+1)}>Retry</Button></div> : loading ? <AnimatedLoadingState layout="list" count={3} title="Loading participants" message={null}/> : data?.total > 0 ? <div className="travel-plan-field-list">
      {data.items.map(item=><div className="travel-plan-item" key={item.id}><div className="travel-plan-field-list__heading"><strong>{item.name}</strong><span>{label(item.decision)}</span></div><small>{item.email}</small>{item.delivery_status && <small>Delivery: {label(item.delivery_status)} · {item.revoked_at?"Revoked":Date.parse(item.expires_at)<=Date.now()?"Expired":"Active"}</small>}
      {canDeliver && item.share_id && item.delivery_status!=="processing" && <div className="travel-plan-builder__actions">
        {sendAllowed && !item.revoked_at && Date.parse(item.expires_at)>Date.now() && data.deliveryEnabled && !["pending","processing"].includes(item.delivery_status) && record.status!=="expired" && <Button type="button" variant="secondary" icon={null} disabled={busy||disabled} onClick={()=>setLinkAction({action:"resend",item})}>Resend</Button>}
        {sendAllowed && data.deliveryEnabled && !["pending","processing"].includes(item.delivery_status) && record.status!=="expired" && <Button type="button" variant="secondary" icon={null} disabled={busy||disabled} onClick={()=>setLinkAction({action:"regenerate",item})}>Regenerate</Button>}
        {!item.revoked_at && <Button type="button" variant="ghost" icon={null} disabled={busy||disabled} onClick={()=>setLinkAction({action:"revoke",item})}>Revoke</Button>}
      </div>}</div>)}

      <div className="travel-plan-builder__actions"><Button type="button" variant="secondary" icon={null} disabled={busy || disabled} onClick={()=>setRetry(value=>value+1)}>Refresh status</Button>{sendAllowed && session.user.permissions.includes("plans.deliver") && ["approved","sent","viewed"].includes(record.status) && <Button type="button" variant="primary" disabled={busy || disabled || !data.deliveryEnabled || data.items.every(item=>item.delivery_status || item.decision!=="pending")} onClick={()=>setConfirmSend(true)}>Send proposal</Button>}</div>
      {!data.deliveryEnabled && <p className="travel-plan-section-note">Client delivery is not enabled.</p>}
    </div> : sendAllowed && canManage && record.status === "approved" ? <form className="travel-plan-create" onSubmit={submit}>
      <fieldset className="travel-plan-edit-lock" disabled={disabled || busy || confirm}>
        {rows.map((item,index)=><div className="travel-plan-item" key={item.id}><div className="travel-plan-editor-grid"><TextField label={"Participant " + (index+1)} value={item.name} required maxLength={160} onChange={event=>update(item.id,"name",event.target.value)}/><TextField label="Email" type="email" required maxLength={254} value={item.email} onChange={event=>update(item.id,"email",event.target.value)}/></div>{rows.length>2 && <Button type="button" variant="ghost" onClick={()=>setRows(current=>current.filter(row=>row.id!==item.id))}>Remove</Button>}</div>)}
        <div className="travel-plan-builder__actions"><Button type="button" disabled={rows.length>=100} onClick={()=>setRows(current=>[...current,{id:crypto.randomUUID(),name:"",email:""}])}>Add participant</Button><Button type="submit" variant="primary" loading={busy} loadingLabel="Saving…">Lock roster</Button></div>
      </fieldset>
    </form> : <p className="travel-plan-section-note">No participants added.</p>}
    <ERPConfirmDialog open={Boolean(linkAction)} title={linkAction?.action==="revoke"?"Revoke link?":linkAction?.action==="regenerate"?"Regenerate link?":"Resend link?"} message={linkAction?.action==="revoke"?"This link will no longer work.":linkAction?.action==="regenerate"?"The previous link will stop working.":"The existing link will be sent again."} confirmLabel={linkAction?.action==="revoke"?"Revoke":linkAction?.action==="regenerate"?"Regenerate":"Resend"} onCancel={()=>setLinkAction(null)} onConfirm={()=>void manageLink()}/>
    <ERPConfirmDialog open={confirmSend} title="Send proposal?" message="Each participant will receive their own private link to review this approved proposal." confirmLabel="Send proposal" onCancel={()=>setConfirmSend(false)} onConfirm={()=>void queueDelivery()}/>
    <ERPConfirmDialog open={confirm} title="Lock group roster?" message="Every participant must accept this approved revision. Changing the roster requires a new approved revision." confirmLabel="Lock roster" onCancel={()=>setConfirm(false)} onConfirm={()=>void save()}/>
  </section></>;
}

export default function TravelPlanBuilder({ api, session, reference, onBack, onOpenReference, onDirtyChange, onBusyChange }) {
  const { pushToast } = useToast();
  const writer = useRef(null);
  const versionRef = useRef(0);
  const bodyRef = useRef(null);
  const actionLock = useRef(false);
  const [record, setRecord] = useState(null);
  const [body, setBody] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [participantBusy, setParticipantBusy] = useState(false);
  const [depositConfirmed, setDepositConfirmed] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [confirmDiscardUpdate,setConfirmDiscardUpdate]=useState(false);
  const [confirmPublishUpdate,setConfirmPublishUpdate]=useState(false);
  const [confirmTurn,setConfirmTurn]=useState(false);
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState({ status: "saved", error: "", dirty: false });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState("desktop");
  const [deliveryAction, setDeliveryAction] = useState(null);
  const [newSectionType, setNewSectionType] = useState("itinerary");
  const [feedbackRevision, setFeedbackRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      api.get(`/api/agent/travel-plans/${reference}`, { responseMode: "data" }),
      api.get(`/api/agent/travel-plans/${reference}/revisions`, { responseMode: "data" }),
    ]).then(([plan, revisions]) => {
      if (!active) return;
      // Anonymised plans have no contents left to edit or preview.
      if (plan.anonymised_at) { setRecord(plan); setHistory(revisions.items || []); return; }
      setRecord(plan); bodyRef.current = plan.body; setBody(plan.body); setHistory(revisions.items || []); versionRef.current = plan.version;
      const autosave = createDraftAutosave({
        read: () => api.get(`/api/agent/travel-plans/${reference}`, { responseMode: "data" }),
        save: (nextBody, expectedVersion) => api.post(`/api/agent/travel-plans/${reference}/draft`, {
          responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { body: nextBody, expectedVersion },
        }),
        onState: state => { setSaveState(state); onDirtyChange?.(state.dirty); },
        onSaved: (result, replace) => {
          if (!active) return;
          versionRef.current = result.version;
          setRecord(current => ({ ...current, ...result }));
          if (replace && result.body) { bodyRef.current = result.body; setBody(result.body); }
          void api.get(`/api/agent/travel-plans/${reference}/revisions`, { responseMode: "data" })
            .then(revisions => { if (active && versionRef.current === result.version) setHistory(revisions.items || []); })
            .catch(() => { /* Saving remains successful even if history cannot refresh. */ });
        },
      });
      autosave.reset(plan.body, plan.version); writer.current = autosave;
    }).catch(nextError => { if (active) setError(nextError.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; writer.current?.dispose(); writer.current = null; onDirtyChange?.(false); };
  }, [api, session.csrfToken, reference, onDirtyChange]);

  useEffect(() => { onBusyChange?.(loading || Boolean(busy) || paymentBusy || participantBusy || saveState.status === "saving"); return () => onBusyChange?.(false); }, [loading, busy, paymentBusy, participantBusy, saveState.status, onBusyChange]);

  const edit = updater => {
    if (actionLock.current || paymentBusy || record?.completed_at || (record?.amendment_status||record?.status) !== "draft" || (record.stage === "pack" && !depositConfirmed) || !session.user.permissions.includes("plans.write")) return;
    const next = typeof updater === "function" ? updater(bodyRef.current) : updater;
    bodyRef.current = next;
    setBody(next);
    writer.current?.edit(next);
  };
  const editTrip = (key, value) => edit(current => ({
    ...current,
    // Stops set the destination headline, so staff enter places once.
    trip: key === "destinations" && value?.length
      ? { ...current.trip, destinations: value, destination: destinationsHeadline(value) }
      : { ...current.trip, [key]: value },
    sections: key === "currency"
      ? current.sections.map(section => ["budget", "spending"].includes(section.type) ? { ...section, content: { ...section.content, currency: value } } : section)
      : current.sections,
  }));
  const editCover = (key, value) => edit(current => ({ ...current, cover: { ...current.cover, [key]: value } }));
  const editPackDetails = (key,value) => edit(current=>({...current,packDetails:{...current.packDetails,[key]:value}}));
  const editClosing = (key, value) => edit(current => ({ ...current, closing: { ...current.closing, [key]: value } }));
  const editSection = (id, updater) => edit(current => ({ ...current, sections: current.sections.map(section => section.id === id ? updater(section) : section) }));
  const moveSection = (index, offset) => edit(current => {
    const sections = [...current.sections]; const target = index + offset;
    if (target < 0 || target >= sections.length) return current;
    [sections[index], sections[target]] = [sections[target], sections[index]];
    return { ...current, sections };
  });
  const duplicateSection = section => edit(current => {
    const index = current.sections.findIndex(item => item.id === section.id);
    const copy = renewIds(structuredClone(section)); copy.title = `${section.title.slice(0, 115)} copy`;
    return { ...current, sections: [...current.sections.slice(0, index + 1), copy, ...current.sections.slice(index + 1)] };
  });
  const removeSection = section => edit(current => ({ ...current, sections: current.sections.filter(item => item.id !== section.id) }));
  const addAllSections = () => edit(current => addMissingTravelPlanSections(current, { stage: record.stage }));
  const addSection = () => edit(current => ({ ...current, sections: [...current.sections, createTravelPlanSection(newSectionType, current.trip.startDate, current.trip.currency)] }));

  const save = async event => {
    event?.preventDefault();
    if (actionLock.current) return;
    actionLock.current = true; setError(""); setBusy("save");
    try {
      // The inline save status confirms success; failures surface through the writer.
      await writer.current?.flush(true);
    } finally { actionLock.current = false; setBusy(""); }
  };
  const transition = async action => {
    if (actionLock.current) return;
    actionLock.current = true; setBusy(action); setError("");
    try {
      if (!(await writer.current?.flush(true))) return;
      const result = await api.post(`/api/agent/travel-plans/${reference}/${action}`, {
        responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { expectedVersion: versionRef.current },
      });
      if(result.reference&&result.reference!==reference){
        pushToast({tone:"success",title:action==="start-proposal-update"?"Linked proposal created":"Travel Pack update created"});
        onOpenReference?.(result.reference);
        return;
      }
      setRecord(current => ({ ...current, ...result }));
      if (result.body) { bodyRef.current=result.body;setBody(result.body);versionRef.current=result.version;writer.current?.reset(result.body,result.version); }
      if(action==="start-update"||action==="turn-into-travel-plan"||action.startsWith("update/")) {
        const historyResult=await api.get(`/api/agent/travel-plans/${reference}/revisions`,{responseMode:"data"}).catch(()=>null);
        if(historyResult)setHistory(historyResult.items||[]);
      }
      const titles={"start-update":"Update draft created","start-proposal-update":"Linked proposal created","update/review":"Update submitted for review","update/approve":"Update approved","update/publish":"Update published","update/return":"Update returned to draft","update/discard":"Update discarded",convert:"Travel pack created","turn-into-travel-plan":"Turned into a travel plan",approve:"Travel plan approved","return-draft":"Returned to draft","submit-review":"Review requested"};
      pushToast({ tone: "success", title: titles[action]||"Travel plan updated",message:action==="update/publish"&&result.acceptanceRequired?"Participants must accept the revised proposal.":undefined });
    } catch (nextError) { pushToast({ tone: "error", title: "Travel plan not updated", message: nextError.message }); }
    finally { actionLock.current = false; setBusy(""); }
  };

  const requestBack = () => {
    if (actionLock.current || paymentBusy || participantBusy || saveState.status === "saving") return;
    if (saveState.dirty) setConfirmExit(true);
    else onBack();
  };

  if (loading) return <AnimatedLoadingState layout="form" count={8} title="Loading travel plan" message={null}/>;
  if (record?.anonymised_at) return <section className="travel-plan-builder" aria-label={`Travel plan ${record.reference}`}>
    <header className="travel-plan-builder__header">
      <div><Button type="button" variant="secondary" onClick={onBack}>Back to {record.stage === "pack" ? "Travel Packs" : "Proposals"}</Button><h2>{record.reference}</h2></div>
    </header>
    <AnonymisedNotice at={record.anonymised_at}/>
    <dl className="travel-plan-anonymised">
      <div><dt>Destination</dt><dd>{record.destination}</dd></div>
      <div><dt>Dates</dt><dd>{staffDate(record.start_date)} – {staffDate(record.end_date)}</dd></div>
      <div><dt>Status</dt><dd>{record.status.replaceAll("_", " ")}</dd></div>
    </dl>
  </section>;
  if (!body || !record) return <InlineNotice tone="danger" title="Travel plan unavailable" message={error || "This travel plan could not be opened."}/>;

  const canApprove = session.user.permissions.includes("plans.approve");
  const canSubmit = session.user.permissions.includes("plans.review.submit");
  const planningAllowed = record.stage !== "pack" || depositConfirmed;
  const workingStatus=record.amendment_status||record.status;
  const updating=Boolean(record.amendment_status);
  const canWrite=session.user.permissions.includes("plans.write");
  // A completed trip is read-only until an Owner or Superadmin reopens it.
  const tripClosed=Boolean(record.completed_at);
  const tripChip=tripLifecycleChip(record);
  const isTrip=Boolean(tripChip);
  // Proposals are for group trips only; older non-group proposals stay readable.
  const notGroupProposal=record.stage==="proposal"&&record.proposal_allowed===false;
  // Group Travel Packs get one seat box per traveller: the larger of the trip's
  // traveller count and the participants who accepted the proposal.
  const groupTravellers=Array.isArray(record.group_travellers)?record.group_travellers:[];
  const seatGroup=record.stage==="pack"&&record.group_trip?{travellers:groupTravellers,count:Math.max(groupTravellers.length,body.trip.travellerCount||0,1)}:null;
  const canTurnIntoPlan=!tripClosed&&notGroupProposal&&!record.proposal_shared&&canWrite&&!updating&&!record.related_pack_id&&["draft","ready_for_review","approved"].includes(record.status);
  const canStartUpdate=!tripClosed&&!notGroupProposal&&canWrite&&planningAllowed&&!updating&&Boolean(record.approved_revision_id)&&(record.stage==="proposal"?["approved","sent","viewed","accepted","declined","expired"].includes(record.status):["approved","delivered"].includes(record.status));
  const editable = !tripClosed && planningAllowed && workingStatus === "draft" && canWrite;
  const sectionOptions = travelPlanSectionOptionsFor(record?.stage);
  const outstanding = record.stage === "pack" ? packOutstanding(body) : [];
  const missingCount = sectionOptions.filter(([type]) => !body.sections.some(section => section.type === type)).length;
  return <section className="travel-plan-builder" aria-label={`Edit ${body.trip.title}`}>
    <header className="travel-plan-builder__header">
      <div><Button type="button" variant="secondary" disabled={Boolean(busy) || paymentBusy || participantBusy || saveState.status === "saving"} onClick={requestBack}>Back to {record.stage === "pack" ? "Travel Packs" : "Proposals"}</Button><h2>{body.trip.title}</h2>{tripChip&&<StatusPill className="travel-plan-builder__trip" tone={tripChip.tone}>{tripChip.label}</StatusPill>}<p className="travel-plan-builder__meta">{record.reference} · {label(travelPlanStatus(record))}{updating&&" · Update "+label(record.amendment_status)}{record.client_updated_at&&` · Updated ${updatedDate(record.client_updated_at)}`}</p></div>
    </header>
    <RetentionHold api={api} session={session} type="travel_plan" id={record.id}
      hold={record.retention_hold_at ? { reason: record.retention_hold_reason, heldAt: record.retention_hold_at } : null}
      onChange={hold => setRecord(current => ({ ...current, retention_hold_reason: hold?.reason ?? null, retention_hold_at: hold?.heldAt ?? null }))}/>
    <div className="travel-plan-builder__command">
      <p role="status" data-save-state={saveState.status}>{saveState.status === "saving" ? "Saving…" : saveState.status === "error" ? "Save needs attention" : saveState.dirty ? "Unsaved changes" : `Saved · version ${versionRef.current}`}</p>
      <div className="travel-plan-builder__actions"><Button type="button" variant="secondary" aria-haspopup="dialog" onClick={() => setPreviewOpen(true)}>Preview</Button>{editable && <Button type="button" disabled={Boolean(busy) || paymentBusy || participantBusy} loading={busy === "save"} loadingLabel="Saving…" onClick={save}>Save draft</Button>}
        {deliveryAction&&<Button type="button" variant="primary" disabled={deliveryAction.disabled} loading={deliveryAction.pending} loadingLabel="Sending…" onClick={deliveryAction.activate}>Send Travel Pack</Button>}
        {editable && canSubmit && <Button type="button" variant="primary" disabled={Boolean(busy) || paymentBusy || participantBusy} loading={busy === (updating?"update/review":"submit-review")} loadingLabel="Submitting…" onClick={() => transition(updating?"update/review":"submit-review")}>Send for review</Button>}
        {planningAllowed && ["draft", "ready_for_review"].includes(workingStatus) && canApprove && <Button type="button" variant="primary" icon="check" disabled={Boolean(busy) || paymentBusy || participantBusy} loading={busy === (updating?"update/approve":"approve")} loadingLabel="Approving…" onClick={() => transition(updating?"update/approve":"approve")}>{updating?"Approve update":"Approve"}</Button>}
        {updating&&workingStatus==="approved"&&canApprove&&<Button type="button" variant="primary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy==="update/publish"} loadingLabel="Publishing…" onClick={()=>setConfirmPublishUpdate(true)}>Publish update</Button>}
        {canTurnIntoPlan&&<Button type="button" variant="primary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy==="turn-into-travel-plan"} loadingLabel="Turning…" onClick={()=>setConfirmTurn(true)}>Turn into travel plan</Button>}
        {canStartUpdate&&<Button type="button" variant="primary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy==="start-update"} loadingLabel="Opening…" onClick={()=>transition("start-update")}>{record.stage==="pack"?"Update Travel Pack":"Update Proposal"}</Button>}
        {record.stage==="pack"&&record.proposal_snapshot_revision_id&&canWrite&&!updating&&!tripClosed&&<Button type="button" variant="secondary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy==="start-proposal-update"} loadingLabel="Creating…" onClick={()=>transition("start-proposal-update")}>Update proposal</Button>}
        {["ready_for_review","approved"].includes(workingStatus)&&canApprove&&(!canStartUpdate||updating)&&<Button type="button" variant="secondary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy===(updating?"update/return":"return-draft")} loadingLabel="Returning…" onClick={()=>setConfirmReturn(true)}>{workingStatus==="approved"?"Reopen draft":"Return for correction"}</Button>}
        {updating&&(canApprove||(canWrite&&workingStatus==="draft"))&&<Button type="button" variant="secondary" disabled={Boolean(busy)||paymentBusy||participantBusy} loading={busy==="update/discard"} loadingLabel="Discarding…" onClick={()=>setConfirmDiscardUpdate(true)}>Discard update</Button>}
      </div>
    </div>
    {error && <InlineNotice tone="danger" title="Travel plan request unsuccessful" message={error}/>} 
    {saveState.error && <InlineNotice tone="danger" title="Draft not saved" message={saveState.error}/>} 
    {record.stage==="pack"&&record.status!=="delivered"&&outstanding.length>0&&<InlineNotice tone="warning" title="Before sending" message={outstanding.map(item=>item.label).join(" · ")}/>}
    {tripClosed&&<InlineNotice tone="info" dismissible={false} title="Trip completed" message="This trip is read-only. Notes, payments, refunds and feedback still work. An Owner or Superadmin can reopen it to make changes."/>}
    {updating&&<InlineNotice tone="info" title={workingStatus==="approved"?"Update approved, not published":"Unpublished update"} message="Clients continue to see the previous approved version."/>}
    {notGroupProposal&&<InlineNotice tone="info" dismissible={false} title="Not a group trip" message={record.proposal_shared?"Proposals are only for group trips. Links already sent keep working and can be revoked, but this proposal can’t be sent again.":"Proposals are only for group trips. Turn this into a travel plan to deliver it as a Travel Pack."}/>}
    {isTrip && <TripCloseoutPanel api={api} session={session} reference={reference} disabled={Boolean(busy)||paymentBusy||participantBusy}
      onChange={view => { setRecord(current => ({ ...current, lifecycle: view.lifecycle, closeout_overdue: view.overdue, completed_at: view.completion?.at ?? null, cancelled_at: view.cancellation?.at ?? null })); setFeedbackRevision(value => value + 1); }}/>}
    {record.stage === "proposal" && (!notGroupProposal||record.proposal_shared) && <ProposalParticipantsPanel api={api} session={session} record={record} sendAllowed={!notGroupProposal} showRoster={!updating && ["approved","sent","viewed","accepted","declined","expired"].includes(record.status)} disabled={Boolean(busy)} onBusyChange={setParticipantBusy} onConvert={()=>setConvertOpen(true)}/>}
    <ConversionSummary api={api} reference={reference} open={convertOpen} converting={busy==="convert"} onCancel={()=>setConvertOpen(false)} onConfirm={async()=>{await transition("convert");setConvertOpen(false);}}/>
    {record.stage === "pack" && <TravelPlanPaymentPanel api={api} session={session} reference={reference} currency={body.trip.currency} disabled={Boolean(busy)} onBusyChange={setPaymentBusy} onDepositChange={setDepositConfirmed}/>}
    {!updating && record.stage==="pack" && ["approved","delivered"].includes(record.status) && <PackDeliveryPanel api={api} session={session} record={record} disabled={Boolean(busy)||paymentBusy} onBusyChange={setParticipantBusy} onPrimaryActionChange={setDeliveryAction}/>}
    {!updating && record.id && session.user.permissions?.includes("feedback.read") && ((record.stage==="pack" && ["approved","delivered"].includes(record.status)) || (record.stage==="proposal" && record.status==="accepted")) && <TravelPlanFeedbackPanel key={feedbackRevision} api={api} session={session} record={record}/>}
    {record.stage === "pack" && !planningAllowed && record.status === "draft" && <p className="travel-plan-section-note">Confirm the required deposit to unlock planning.</p>}
    {["approved","sent","viewed","accepted","declined","expired","delivered"].includes(record.status)&&<CommunicationHistory api={api} reference={reference}/>}
    {editable && <form className="travel-plan-builder__form" onSubmit={save}><fieldset className="travel-plan-edit-lock" disabled={Boolean(busy) || paymentBusy || participantBusy}>
      <fieldset className="travel-plan-editor-panel"><legend>Trip details</legend><div className="travel-plan-editor-grid">
        <TextField label="Plan title" required maxLength={160} value={body.trip.title} onChange={event => editTrip("title", event.target.value)}/>
        {!body.trip.destinations?.length && <TextField label="Destination" required maxLength={160} value={body.trip.destination} onChange={event => editTrip("destination", event.target.value)}/>}
        <DateField label="Start date" clearable={false} required value={body.trip.startDate} onChange={event => editTrip("startDate", event.target.value)}/>
        <DateField label="End date" clearable={false} required value={body.trip.endDate} onChange={event => editTrip("endDate", event.target.value)}/>
        <TextField label="Prepared for" maxLength={160} value={body.trip.travellerLabel || ""} onChange={event => editTrip("travellerLabel", event.target.value)}/>
        <TextField label="Number of travellers" type="number" min="1" max="500" value={body.trip.travellerCount ?? ""} onChange={event => editTrip("travellerCount", event.target.value === "" ? undefined : Math.min(500, Math.max(1, Math.round(Number(event.target.value)))))}/>
        <TravelCurrencyField value={body.trip.currency} disabled={body.sections.some(section=>section.type==="budget"&&section.content.options.some(option=>option.lines.some(line=>line.amountMinor>0)))} onChange={event => editTrip("currency", event.target.value)}/>
      </div>{record.group_trip_switchable && <GroupTripSwitch api={api} session={session} reference={reference} checked={record.group_trip_marked === true} onChange={result => setRecord(current => ({ ...current, ...result }))}/>}<DestinationsField values={body.trip.destinations} onChange={destinations => editTrip("destinations", destinations)}/></fieldset>
      <fieldset className="travel-plan-editor-panel"><legend>Cover</legend><div className="travel-plan-editor-grid">
        <SelectField label="Cover layout" value={body.cover.layout} onChange={event => editCover("layout", event.target.value)}><option value="editorial">Editorial</option><option value="classic">Classic</option><option value="immersive">Immersive</option></SelectField>
        <TextField label="Headline" required maxLength={160} value={body.cover.headline} onChange={event => editCover("headline", event.target.value)}/>
        <TextareaField label="Subheading" maxLength={500} value={body.cover.subheading || ""} onChange={event => editCover("subheading", event.target.value)}/>
      </div>{record.stage==="pack"&&<TravelPlanPhotoPicker api={api} session={session} single maximum={1} label="Cover image" photos={body.cover.heroMediaId?[{mediaId:body.cover.heroMediaId,alt:body.trip.destination}]:[]} onChange={photos=>editCover("heroMediaId",photos[0]?.mediaId||null)}/>}</fieldset>
      {record.stage==="pack"&&<fieldset className="travel-plan-editor-panel"><legend>Welcome & trip essentials</legend><div className="travel-plan-editor-grid"><TextareaField label="Welcome letter" rows={5} maxLength={4000} value={body.packDetails?.welcome||""} onChange={event=>editPackDetails("welcome",event.target.value)}/><TextField label="Trip purpose" maxLength={200} value={body.packDetails?.purpose||""} onChange={event=>editPackDetails("purpose",event.target.value)}/><TextareaField label="Practical information" rows={4} maxLength={4000} value={body.packDetails?.practicalInfo||""} onChange={event=>editPackDetails("practicalInfo",event.target.value)}/><TextareaField label="Travel insurance guidance" rows={4} maxLength={4000} value={body.packDetails?.insurance||""} onChange={event=>editPackDetails("insurance",event.target.value)}/><TextField label="Sign-off" placeholder="With love," maxLength={80} value={body.packDetails?.signOff||""} onChange={event=>editPackDetails("signOff",event.target.value)}/><TextField label="Signature name" placeholder="Abena" maxLength={80} value={body.packDetails?.signature||""} onChange={event=>editPackDetails("signature",event.target.value)}/><TextareaField label="Planner's note" rows={3} maxLength={1000} value={body.packDetails?.plannerNote||""} onChange={event=>editPackDetails("plannerNote",event.target.value)}/></div><FactList title="Trip facts" hint="Weather, time zone, language, currency, visa, flight time." values={body.packDetails?.facts||[]} maximum={12} onChange={facts=>editPackDetails("facts",facts)}/><StringList title="When you land" values={body.packDetails?.onArrival||[]} maximum={20} onChange={onArrival=>editPackDetails("onArrival",onArrival)}/></fieldset>}
      <section className="travel-plan-editor-panel" aria-labelledby="plan-sections-heading"><div className="travel-plan-editor-panel__title"><h3 id="plan-sections-heading">Plan sections</h3><div className="travel-plan-add-section"><SelectField label="Section type" value={newSectionType} onChange={event => setNewSectionType(event.target.value)}>{sectionOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</SelectField><Button type="button" disabled={body.sections.length >= 80} onClick={addSection}>Add section</Button><Button type="button" variant="secondary" disabled={!missingCount || body.sections.length + missingCount > 80} onClick={addAllSections}>Add all sections</Button></div></div>
        <ol className="travel-plan-section-list">{body.sections.map((section, index) => <li key={section.id}>
          <div className="travel-plan-section-list__heading"><div><small>{label(section.type)}</small><TextField label="Section title" hideLabel value={section.title} maxLength={120} onChange={event => editSection(section.id, item => ({ ...item, title: event.target.value }))}/></div>{!section.visible && <StatusPill tone="neutral">Hidden</StatusPill>}</div>
          {section.type==="documents"&&record.stage==="pack"?<BookingAttachments api={api} session={session} reference={reference} section={section} onChange={next=>editSection(section.id,()=>next)} onBusyChange={setParticipantBusy}/>:<TravelPlanSectionEditor section={section} trip={body.trip} isPack={record.stage==="pack"} group={seatGroup} api={api} session={session} onChange={next => editSection(section.id, () => next)}/>}
          <div className="travel-plan-section-list__controls"><SelectField label="Layout" value={section.layout} onChange={event => editSection(section.id, item => ({ ...item, layout: event.target.value }))}>{!getTravelPlanLayouts(section.type).includes(section.layout) && <option value={section.layout} disabled>{label(section.layout)} (not available)</option>}{getTravelPlanLayouts(section.type).map(item => <option key={item} value={item}>{label(item)}</option>)}</SelectField>
            <Button type="button" variant="ghost" icon={section.visible ? "hide" : "preview"} onClick={() => editSection(section.id, item => ({ ...item, visible: !item.visible }))}>{section.visible ? "Hide" : "Show"}</Button>
            <Button type="button" variant="ghost" disabled={body.sections.length >= 80} onClick={() => duplicateSection(section)}>Duplicate</Button>
            <Button type="button" variant="ghost" disabled={index === 0} onClick={() => moveSection(index, -1)}>Move up</Button>
            <Button type="button" variant="ghost" disabled={index === body.sections.length - 1} onClick={() => moveSection(index, 1)}>Move down</Button>
            <Button type="button" variant="danger" disabled={body.sections.length === 1} onClick={() => removeSection(section)}>Remove</Button>
          </div>
        </li>)}</ol>
      </section>
      <fieldset className="travel-plan-editor-panel"><legend>Closing</legend><div className="travel-plan-editor-grid">
        <TextField label="Heading" required maxLength={160} value={body.closing.heading} onChange={event => editClosing("heading", event.target.value)}/>
        <TextareaField label="Message" required maxLength={2000} value={body.closing.message} onChange={event => editClosing("message", event.target.value)}/>
        <SelectField label="Client action" value={body.closing.action} onChange={event => editClosing("action", event.target.value)}><option value="confirm">Confirm</option><option value="contact">Contact</option><option value="download">Download</option><option value="none">No action</option></SelectField>
        <TextField label="Action label" maxLength={80} value={body.closing.actionLabel || ""} onChange={event => editClosing("actionLabel", event.target.value)}/>
      </div>{record.stage==="pack"&&<TravelPlanPhotoPicker api={api} session={session} single maximum={1} label="Closing image" photos={body.closing.mediaId?[{mediaId:body.closing.mediaId,alt:"Travel memories"}]:[]} onChange={photos=>editClosing("mediaId",photos[0]?.mediaId||null)}/>}</fieldset>
    </fieldset></form>}
<HistoryDisclosure title="Version history" count={history.length}><ActivityList title="Travel plan revisions" items={history.map(item => ({ ...item, reference: `${reference}-${item.version}`, action: `${label(item.stage)} revision ${item.version}`, actorName: item.actorName }))}/></HistoryDisclosure>
    <PreviewModal open={previewOpen} title={`${record.stage === "pack" ? "Travel Pack" : "Proposal"} preview`} description="Preview of the current working version. Client access is unchanged." onClose={() => setPreviewOpen(false)} className="twe-travel-plan-preview-modal">
      <div className="travel-plan-preview-toolbar" role="group" aria-label="Preview size"><Button type="button" icon={null} variant={previewViewport === "desktop" ? "primary" : "secondary"} aria-pressed={previewViewport === "desktop"} onClick={() => setPreviewViewport("desktop")}>Desktop</Button><Button type="button" icon={null} variant={previewViewport === "mobile" ? "primary" : "secondary"} aria-pressed={previewViewport === "mobile"} onClick={() => setPreviewViewport("mobile")}>Mobile</Button></div>
      <div className="travel-plan-preview-frame" data-viewport={previewViewport}>{previewOpen&&<LoadBoundary title="Preview didn’t load" message="Save your changes, then reload the page to try again."><Suspense fallback={null}><TravelPlanPreview api={api} session={session} reference={reference} body={body} isPack={record.stage === "pack"}/></Suspense></LoadBoundary>}</div>
    </PreviewModal>
    <ERPConfirmDialog open={confirmReturn} title="Return to draft?" message={updating?"The update will need approval again. The current client version remains unchanged.":"The plan will need approval again before it can be sent."} confirmLabel="Return to draft" onCancel={() => setConfirmReturn(false)} onConfirm={() => { setConfirmReturn(false); void transition(updating?"update/return":"return-draft"); }}/>
    <ERPConfirmDialog open={confirmDiscardUpdate} title="Discard this update?" message="The previously approved version will remain current." confirmLabel="Discard update" confirmTone="danger" onCancel={()=>setConfirmDiscardUpdate(false)} onConfirm={()=>{setConfirmDiscardUpdate(false);void transition("update/discard");}}/>
    <ERPConfirmDialog open={confirmTurn} title="Turn into a travel plan?" message="It moves to Travel Packs as a draft with the same content, and needs review and approval before you send it." confirmLabel="Turn into travel plan" onCancel={()=>setConfirmTurn(false)} onConfirm={()=>{setConfirmTurn(false);void transition("turn-into-travel-plan");}}/>
    <ERPConfirmDialog open={confirmPublishUpdate} title="Publish this update?" message={record.stage==="proposal"?"Participants are emailed that the proposal has changed. Their existing link opens this version. Material changes require a new decision.":"Travellers are emailed that their travel pack has changed. Their existing link opens this version, with access dates updated to the new trip end."} confirmLabel="Publish update" onCancel={()=>setConfirmPublishUpdate(false)} onConfirm={()=>{setConfirmPublishUpdate(false);void transition("update/publish");}}/>
    <ERPConfirmDialog open={confirmExit} title="Discard unsaved changes?" message="Your unsaved edits will be lost when you leave this travel plan." confirmLabel="Discard changes" confirmTone="danger" onCancel={() => setConfirmExit(false)} onConfirm={() => { setConfirmExit(false); if (saveState.status !== "saving" && !busy) onBack(); }}/>
  </section>;
}
