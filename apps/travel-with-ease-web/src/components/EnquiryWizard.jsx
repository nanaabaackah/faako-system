import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserApiClient } from "@faako/api-client/browser";
import { Button, Checkbox, Radio, SelectField, TextField, TextareaField, DateField, IconsaxIcon, AnimatedLoadingState, InlineNotice, ERPModal, ToastProvider, useToast } from "@faako/ui";
import {
  QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds, branching,
  questionnaireRoute, questionnaireSteps, questions, selectedServiceFromAnswers, isTravelDateRangeQuestion, isValidTravelDateRange, FLEXIBLE_TRAVEL_DATES, TRAVEL_DATE_FLEXIBILITY, formatTravelDates, parseTravelDates,
} from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";
import { detailedDefinitionSchema, detailedApplicableIds, detailedRoute } from "../../../travel-with-ease-api/src/enquiries/questionnaires/configuration.js";
import { HELP_CHOICE, answersWithService, choicesForEntry, entryWithService } from "../lib/service-choice.js";
import ServiceChoices from "./ServiceChoices.jsx";
import TurnstileChallenge from "./TurnstileChallenge.jsx";
import "../styles/components/enquiry-form.css";
import "@faako/ui/twe-feedback.css";

const contactIds = { name: "476632894", phone: "1078451195", email: "214964047" };
const empty = (value) => value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

function questionError(question, value, answers) {
  const conditional = (question.id === "1653151808" && selectedServiceFromAnswers(answers) === "not_sure")
    || question.id === branching.groupDestinationDetailsQuestionId
    || question.id === branching.groupCostCoverageDetailsQuestionId;
  if ((question.required || conditional) && empty(value)) return "Answer this question to continue.";
  if (isTravelDateRangeQuestion(question) && !empty(value) && !isValidTravelDateRange(value)) return "Choose a departure and return date, with return on or after departure. If your dates are flexible, tick the box and add either date.";
  if (question.maxSelections && Array.isArray(value) && value.length > question.maxSelections) return `Choose no more than ${question.maxSelections}.`;
  if (question.integer && !empty(value)) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < question.min || number > question.max) return question.id === "300000015"
      ? "Group Trip Planning is for four or more travellers. For fewer travellers, choose Full Trip Planning."
      : `Enter a whole number from ${question.min} to ${question.max}.`;
  }
  if (question.format === "currency_amount" && !empty(value) && !/^(GHS|USD|GBP)\s+[0-9][0-9,]*(?:\.[0-9]{1,2})?$/i.test(value)) return "Start with GHS, USD or GBP, for example GHS 10,000.";
  return "";
}

// A stored answer as the form's working state. Incomplete fixed dates
// ("2027-02-12 to ") stay editable so validation can ask for the other date.
function travelDatesState(value) {
  const parsed = parseTravelDates(value);
  if (parsed) return parsed;
  const [start = "", end = ""] = typeof value === "string" && !value.startsWith(FLEXIBLE_TRAVEL_DATES) ? value.split(" to ") : [];
  const date = text => /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  return { flexible: false, start: date(start), end: date(end), flexibilityDays: null };
}

function TravelDateRange({ question, value, onChange, error }) {
  const id = `question-${question.id}`;
  const state = travelDatesState(value);
  const update = next => onChange(formatTravelDates({ ...state, ...next }));
  const departure = state.start || "", returning = state.end || "";
  return <fieldset className="question-date-range" aria-describedby={error ? `${id}-error` : undefined}>
    <legend>{question.label}{question.required && <span aria-hidden="true"> *</span>}</legend>
    {question.description && <p className="question-hint">{question.description}</p>}
    <div className="enquiry-fields-pair">
      <DateField id={id} label={state.flexible ? "Departure date (optional)" : "Departure date"} value={departure} required={question.required && !state.flexible} onChangeValue={next => update({ start: next || null, end: returning && next && returning < next ? null : state.end })} />
      <DateField id={`${id}-return`} label={state.flexible ? "Return date (optional)" : "Return date"} value={returning} min={departure || undefined} required={question.required && !state.flexible} onChangeValue={next => update({ end: next || null })} />
    </div>
    <Checkbox className="enquiry-consent" label="My dates are flexible" checked={state.flexible} onChange={event => update({ flexible: event.target.checked, flexibilityDays: event.target.checked ? state.flexibilityDays : null })}/>
    {state.flexible && <SelectField label="How flexible? (optional)" id={`${id}-flexibility`} value={state.flexibilityDays ? String(state.flexibilityDays) : ""} onChangeValue={next => update({ flexibilityDays: next ? Number(next) : null })}>
      <option value="">Not sure yet</option>
      {TRAVEL_DATE_FLEXIBILITY.map(option => <option key={option.days} value={option.days}>{option.label.slice(1)} either way</option>)}
    </SelectField>}
    {error && <p id={`${id}-error`} className="question-error" role="alert">{error}</p>}
  </fieldset>;
}

export function Question({ question, value, onChange, error }) {
  if (isTravelDateRangeQuestion(question)) return <div className="question-field"><TravelDateRange question={question} value={value} onChange={onChange} error={error}/></div>;
  const describedBy = `${question.id}-hint${error ? ` ${question.id}-error` : ""}`;
  if (question.type === "CHECKBOX") {
    const selected = Array.isArray(value) ? value : [];
    return <fieldset className="question-field" aria-describedby={describedBy}>
      <legend>{question.label}{question.required && <span aria-hidden="true"> *</span>}</legend>
      {question.description && <p id={`${question.id}-hint`} className="question-hint">{question.description}</p>}
      {question.maxSelections && <p className="question-hint">Choose up to {question.maxSelections}.</p>}
      <div className="question-options">{question.options.map(option => <Checkbox key={option} label={option} checked={selected.includes(option)} onChange={event => onChange(event.target.checked ? [...selected, option] : selected.filter(item => item !== option))}/>)}</div>
      {error && <p id={`${question.id}-error`} className="question-error" role="alert">{error}</p>}
    </fieldset>;
  }
  if (question.type === "DROPDOWN") return <div className="question-field"><SelectField label={question.label} id={`question-${question.id}`} value={value || ""} required={question.required} onChangeValue={onChange}><option value="">Choose an option</option>{question.options.map(option => <option key={option} value={option}>{option}</option>)}</SelectField>{question.description && <p className="question-hint">{question.description}</p>}{error && <p className="question-error" role="alert">{error}</p>}</div>;
  if (question.type === "MULTIPLE_CHOICE") return <fieldset className="question-field" aria-describedby={describedBy}>
    <legend>{question.label}{question.required && <span aria-hidden="true"> *</span>}</legend>
    {question.description && <p id={`${question.id}-hint`} className="question-hint">{question.description}</p>}
    <div className="question-options">{question.options.map(option => <Radio key={option} label={option} name={`question-${question.id}`} value={option} checked={value === option} onChange={() => onChange(option)}/>)}</div>
    {error && <p id={`${question.id}-error`} className="question-error" role="alert">{error}</p>}
  </fieldset>;
  const multiline = question.type === "PARAGRAPH_TEXT";
  const type = question.type === "DATE" ? "date" : question.type === "NUMBER" ? "number" : question.inputMode === "email" ? "email" : question.inputMode === "tel" ? "tel" : question.inputMode === "number" || question.id === "836507955" ? "number" : "text";
  const controlProps = {
    id: `question-${question.id}`, value: typeof value === "string" ? value : "",
    onChange: (event) => onChange(event.target.value), required: question.required,
    maxLength: multiline ? 1500 : 500, autoComplete: question.autoComplete,
    "aria-describedby": describedBy, "aria-invalid": Boolean(error),
    ...(type === "number" ? (question.type === "NUMBER" ? { min: -1e9, max: 1e9, step: "0.0001" } : { min: question.min || 1, max: question.max || 100, step: 1 }) : {}),
  };
  return <div className="question-field">
    {multiline ? <TextareaField {...controlProps} label={question.label} hint={question.description} error={error || undefined} rows={4}/> :
      type === "date" ? <DateField id={controlProps.id} label={question.label} hint={question.description} error={error || undefined} value={controlProps.value} onChangeValue={onChange} required={question.required}/> :
      <TextField {...controlProps} label={question.label} hint={question.description} error={error || undefined} type={type}/>}
    
    {question.id === "300000015" && error && <a href="/services/full-trip-planning?service=full-trip-planning#plan">Use Full Trip Planning instead</a>}
  </div>;
}

export default function EnquiryWizard(props) {
  return <ToastProvider presentation="twe"><EnquiryWizardContent {...props}/></ToastProvider>;
}

function EnquiryWizardContent({ serviceChoices }) {
  const { pushToast, dismissToast } = useToast();
  const api = useMemo(() => createBrowserApiClient({
    baseUrl: import.meta.env.DEV ? "" : import.meta.env.PUBLIC_API_BASE_URL || "", credentials: "omit",
  }), []);
  const [access, setAccess] = useState({ state: "loading", token: "", expiresAt: "" });
  const [savedEntry, setSavedEntry] = useState({ entryType: "general", context: {} });
  const [service, setService] = useState("");
  const [answers, setAnswers] = useState({});
  const [configured, setConfigured] = useState(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [errors, setErrors] = useState({});
  const [turnstileToken, setTurnstileToken] = useState("");
  const [resetCount, setResetCount] = useState(0);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const hosted = !import.meta.env.DEV && ["staging", "production"].includes(import.meta.env.PUBLIC_APP_ENV);
  const siteKey = import.meta.env.DEV ? "" : import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || "";
  const [status, setStatus] = useState({ state: "idle", message: "" });
  const operation = useRef(null);
  const pending = useRef(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("continue") || "";
    if (!token) { setAccess({ state: "unavailable", token: "", expiresAt: "" }); return; }
    let active = true;
    api.post("/api/public/enquiries/continuation/context", {
      json: { continuationToken: token }, responseMode: "data",
      fallbackMessage: "This private questionnaire link is unavailable or has expired.",
    }).then((data) => {
      if (!active) return;
      if (data.questionnaire) {
        const { version, definition } = data.questionnaire;
        if (!Number.isInteger(version) || version < 2) throw new Error("Invalid questionnaire version.");
        setConfigured({ version, definition: detailedDefinitionSchema.parse(definition) });
      }
      setSavedEntry({ entryType: data.entryType, context: data.context || {} });
      setService(data.context?.serviceId || "");
      setAnswers({
        [contactIds.name]: data.contact?.name || "",
        [contactIds.phone]: data.contact?.phone || "",
        [contactIds.email]: data.contact?.email || "",
      });
      setAccess({ state: "ready", token, expiresAt: data.expiresAt || "" });
    }).catch(() => active && setAccess({ state: "unavailable", token: "", expiresAt: "" }));
    return () => { active = false; };
  }, [api]);

  const choices = useMemo(() => choicesForEntry(savedEntry, serviceChoices), [savedEntry, serviceChoices]);
  const entry = useMemo(() => choices.length ? entryWithService(savedEntry, service) : savedEntry, [choices, savedEntry, service]);
  const questionMap = useMemo(() => configured ? Object.fromEntries(configured.definition.questions.map(item => [item.id, { ...(questions[item.id]?.type === item.type ? questions[item.id] : {}), ...item }])) : questions, [configured]);
  const applicable = useMemo(() => configured ? detailedApplicableIds(configured.definition, entry.context, answers) : applicableQuestionIds(entry.context, answers), [entry, answers, configured]);
  const route = configured ? detailedRoute(entry.context, answers) : questionnaireRoute(entry.context, answers);
  const steps = useMemo(() => [...(choices.length ? [{ id: "service-choice", title: "Choose your service", questionIds: [], chooseService: true }] : []),
    ...(configured?.definition.steps || questionnaireSteps)
    .filter((step) => step.routes.includes("all") || step.routes.includes(route))
    .map((step) => ({ ...step, questionIds: step.questionIds.filter((id) => applicable.includes(id)
      && !(choices.length && service === HELP_CHOICE && id === branching.serviceRouterQuestionId)) }))
    .filter((step) => step.questionIds.length)], [applicable, route, configured, choices, service]);
  const safeIndex = Math.min(stepIndex, Math.max(steps.length - 1, 0));
  const currentStep = steps[safeIndex];

  useEffect(() => {
    setAnswers((current) => Object.fromEntries(Object.entries(current).filter(([id]) => applicable.includes(id))));
  }, [applicable.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  function updateAnswer(id, value) {
    setAnswers((current) => ({ ...current, [id]: value }));
    setErrors((current) => ({ ...current, [id]: "" }));
  }

  function chooseService(choice) {
    setService(choice);
    setAnswers((current) => answersWithService(current, choice));
    setErrors({});
    setStatus({ state: "idle", message: "" });
  }

  function move(next) {
    if (next > safeIndex) {
      if (currentStep.chooseService && !service) {
        setErrors({ service: "Choose a service, or ask us to help you choose." });
        document.getElementById("question-service")?.focus();
        return;
      }
      const found = Object.fromEntries(currentStep.questionIds.map((id) => [id, questionError(questionMap[id], answers[id], answers)]).filter(([, message]) => message));
      if (Object.keys(found).length) {
        setErrors(found);
        const invalidId = `question-${Object.keys(found)[0]}`;
        (document.getElementById(`${invalidId}-trigger`) || document.getElementById(invalidId))?.focus();
        return;
      }
    }
    setStepIndex(Math.max(0, Math.min(next, steps.length - 1)));
    requestAnimationFrame(() => document.getElementById("enquiry-step-heading")?.focus());
  }

  async function submit(event) {
    event.preventDefault();
    // Pressing Enter in an earlier step continues instead of sending.
    if (safeIndex < steps.length - 1) return move(safeIndex + 1);
    const allErrors = Object.fromEntries(applicable.map((id) => [id, questionError(questionMap[id], answers[id], answers)]).filter(([, message]) => message));
    if (Object.keys(allErrors).length || !consent) {
      setErrors(allErrors);
      setStatus({ state: "error", message: !consent ? "Confirm the privacy acknowledgement before sending." : "Review the highlighted questions." });
      return;
    }
    if (pending.current || (hosted && !turnstileToken)) return;
    const body = {
      continuationToken: access.token, submissionId: crypto.randomUUID(), turnstileToken,
      questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: configured ? `cms.${configured.version}` : QUESTIONNAIRE_VERSION,
      entryType: entry.entryType, sourcePath: "/plan-your-trip", context: entry.context,
      answers: Object.fromEntries(applicable.map((id) => [id, answers[id]]).filter(([, value]) => !empty(value))),
      contact: { name: answers[contactIds.name], phone: answers[contactIds.phone], email: answers[contactIds.email] },
      consent, website,
    };
    const fingerprint = JSON.stringify({ ...body, submissionId: "", turnstileToken: "" });
    if (!operation.current || operation.current.fingerprint !== fingerprint) operation.current = { fingerprint, id: body.submissionId };
    body.submissionId = operation.current.id;
    pending.current = true;
    dismissToast("questionnaire-request");
    setStatus({ state: "sending", message: "Saving your trip details…" });
    try {
      const data = await api.post("/api/public/enquiries/continuation/complete", {
        json: body, responseMode: "data", fallbackMessage: "We could not save your questionnaire. Your answers remain here so you can try again.",
      });
      if (data?.status !== "completed" || !/^[a-f0-9-]{36}$/i.test(data.inquiryId || "")) throw new Error("The service did not confirm your questionnaire. Please try again.");
      window.history.replaceState({}, "", window.location.pathname);
      setStatus({ state: "success", message: "Trip details received. Thank you." });
      setAccess((current) => ({ ...current, state: "completed", token: "" }));
      operation.current = null;
    } catch (error) {
      if (error?.status === 410) {
        window.history.replaceState({}, "", window.location.pathname);
        setAccess({ state: "unavailable", token: "", expiresAt: "" });
      } else {
        setStatus({ state: "error", message: error.message || "We could not save your questionnaire. Try again or contact us on WhatsApp." });
        pushToast({ id: "questionnaire-request", tone: "error", title: "Trip details not saved", message: "Your answers are still in the questionnaire. You can try again." });
      }
    } finally {
      pending.current = false; setTurnstileToken(""); setResetCount((value) => value + 1);
    }
  }

  if (access.state === "loading") return <AnimatedLoadingState title="Opening questionnaire…" />;
  if (access.state === "unavailable") return <div className="enquiry-access-state">
    <InlineNotice tone="warning" title="This private link is unavailable" message="This link has expired or already been used. Request a new one." />
    <div className="enquiry-access-actions"><a className="twe-content-link button" href="/#plan">Send a new enquiry</a><a href="https://wa.me/233208387020" rel="noreferrer">Talk to us on WhatsApp</a></div>
  </div>;
  if (access.state === "completed") return <div className="enquiry-access-state">
    <p>Your questionnaire has been completed.</p>
    <ERPModal open title={route === "group" ? "Your group trip details are in" : "Trip details received"} description="Your private questionnaire is complete." onClose={() => { window.location.href = "/"; }} size="sm" footer={<a className="twe-content-link button" href="/">Return to Travel With Ease</a>}>
      <p>{route === "group" ? "We have added these details to your original enquiry. Nana will contact you about the next steps; a separate short form may be sent to your travellers later." : "We have added these details to your original enquiry. No second enquiry or booking was created."}</p>
    </ERPModal>
  </div>;
  if (!currentStep) return <AnimatedLoadingState compact title="Preparing the questionnaire" message="Loading the form controls." />;

  const disabled = status.state === "sending";
  const contextLabel = !currentStep.chooseService && (entry.context.packageTitle
    || choices.find((item) => item.id === service)?.title || entry.context.serviceTitle);
  return <form className="public-enquiry-form smart-enquiry-form" onSubmit={submit} aria-busy={disabled}>
    {route === "group" && !currentStep.chooseService && <p className="enquiry-context">Complete this form as the group lead. Answer for yourself and the trip; travellers can provide their own details later.</p>}
    {contextLabel && <p className="enquiry-context">Adding details for <strong>{contextLabel}</strong></p>}
    <div className="enquiry-progress" aria-label={`Step ${safeIndex + 1} of ${steps.length}`}><span>Step {safeIndex + 1} of {steps.length}</span><progress value={safeIndex + 1} max={steps.length} /></div>
    <fieldset disabled={disabled} className="enquiry-step">
      <legend id="enquiry-step-heading" tabIndex="-1">{currentStep.title}</legend>
      {currentStep.chooseService && <ServiceChoices choices={choices} value={service} onChange={chooseService} error={errors.service} />}
      {currentStep.questionIds.map((id) => <Question key={id} question={questionMap[id]} value={answers[id]} onChange={(value) => updateAnswer(id, value)} error={errors[id]} />)}
      {safeIndex === steps.length - 1 && <>
        <div className="enquiry-honeypot" aria-hidden="true"><label>Leave this blank<input name="website" value={website} onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} autoComplete="off" /></label></div>
        <p className="enquiry-privacy-note">Do not include passport numbers, dates of birth, medical information, passwords or payment details. <a href="/privacy">Privacy notice</a></p>
        <Checkbox className="enquiry-consent" checked={consent} onChange={event => setConsent(event.target.checked)} required label={route === "group" ? "I confirm that I am authorised to share these group trip details and agree that Travel With Ease may use them to respond to this enquiry." : "I agree that Travel With Ease may use these details to respond to my enquiry."}/>
        {siteKey && <TurnstileChallenge siteKey={siteKey} resetCount={resetCount} onToken={setTurnstileToken} />}
        {hosted && !siteKey && <p>Online enquiries are temporarily unavailable. Contact us on WhatsApp.</p>}
      </>}
    </fieldset>
    <div className="enquiry-actions">
      <Button type="button" disabled={disabled || safeIndex === 0} onClick={() => move(safeIndex - 1)}>Back</Button>
      {safeIndex < steps.length - 1
        ? <Button type="button" disabled={disabled} onClick={() => move(safeIndex + 1)}>{configured?.definition.continueLabel || "Continue"} <IconsaxIcon name="ArrowRight4" /></Button>
        : <Button type="submit" aria-busy={disabled} disabled={disabled || (hosted && !turnstileToken)}>{disabled ? "Saving details…" : configured?.definition.submitLabel || "Submit"} <IconsaxIcon name="ArrowRight4" /></Button>}
    </div>
    {siteKey && safeIndex === steps.length - 1 && <button type="button" className="enquiry-security-retry" onClick={() => setResetCount((value) => value + 1)}>Retry security check</button>}
    {status.message && <p role={status.state === "error" ? "alert" : "status"} aria-live="polite">{status.message}</p>}
  </form>;
}
