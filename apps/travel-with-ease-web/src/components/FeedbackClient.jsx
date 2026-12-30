import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, TravelFeedbackForm, ToastProvider } from "@faako/ui";
import { feedbackClosingDate, feedbackRequest, feedbackTokenFromHash } from "../lib/feedback-client.js";
import "@faako/ui/twe-feedback.css";

const API = import.meta.env.DEV ? "" : import.meta.env.PUBLIC_API_BASE_URL || "";

// The standalone feedback page, for travellers whose travel pack has closed
// or who travelled without one. The same form appears inside the pack.
export default function FeedbackClient() {
  return <ToastProvider presentation="twe"><FeedbackContent/></ToastProvider>;
}
function FeedbackContent() {
  const [state, setState] = useState("loading");
  const [token, setToken] = useState("");
  const [data, setData] = useState(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    const abort = new AbortController();
    const value = feedbackTokenFromHash(window.location.hash);
    setToken(value);
    if (!value) { setState("unavailable"); return () => abort.abort(); }
    feedbackRequest(API, "context", { token: value }, abort.signal).then(result => {
      if (!abort.signal.aborted) { setData(result); setState("ready"); }
    }).catch(error => { if (!abort.signal.aborted) setState([400, 404, 410].includes(error.status) ? "unavailable" : "retry"); });
    return () => { active.current = false; abort.abort(); };
  }, []);
  const call = async (action, payload) => {
    try {
      const result = await feedbackRequest(API, action, { token, ...payload });
      if (active.current) setData(result);
    } catch (error) {
      if ([404, 410].includes(error.status) && active.current) setState("unavailable");
      throw error;
    }
  };
  if (state === "loading") return <section className="private-proposal__access private-proposal__access--loading"><AnimatedLoadingState page variant="detail" title="Opening your feedback form" message={null}/></section>;
  if (state === "unavailable") return <section className="private-proposal__access"><h1>Link unavailable</h1><p>This feedback link has expired or been replaced. Reply to our email if you’d still like to share your thoughts.</p></section>;
  if (state === "retry") return <section className="private-proposal__access"><h1>We couldn’t open your feedback form</h1><p>Check your connection and reload this page.</p></section>;
  const trip = data.tripLabel || "your trip";
  return <section className="private-proposal__access private-feedback">
    <h1>{data.response ? "Your feedback" : "How was " + trip + "?"}</h1>
    {!data.response && <p>{data.firstName ? "Hello " + data.firstName + ", we" : "We"}’d love to hear how it went. It takes about a minute.</p>}
    <TravelFeedbackForm firstName={data.firstName} answer={data.response} editableUntil={feedbackClosingDate(data.expiresAt)}
      onSubmit={feedback => call("submit", { feedback })} onWithdraw={() => call("withdraw", {})}/>
  </section>;
}
