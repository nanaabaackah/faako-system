import { useEffect, useMemo, useState } from "react";
import { TextField, TextareaField, InlineNotice, AnimatedLoadingState } from "@faako/ui";
import Button from "./ActionButton.jsx";
import { Question } from "../../../travel-with-ease-web/src/components/EnquiryWizard.jsx";
import IntakeQuestionFields from "../../../travel-with-ease-web/src/components/IntakeQuestionFields.jsx";
import {
  CONTACT_QUESTION_IDS, LOCKED_QUESTION_IDS, applicableAnswers, hasIntakeAnswers, hasQuestionnaireAnswers,
  intakeAdditionalValues, intakeEditDefinition, intakeValues, questionnaireModel,
} from "../../../travel-with-ease-api/src/enquiries/answer-edits.js";
import { formatEnquiryAnswer } from "../lib/enquiryView.js";

const contactIds = new Set(Object.values(CONTACT_QUESTION_IDS));
const locked = new Set(LOCKED_QUESTION_IDS);
const withoutContact = answers => Object.fromEntries(Object.entries(answers || {}).filter(([id]) => !contactIds.has(id)));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// Corrects an enquiry with the questions the visitor answered, in the version
// they were submitted under. The API applies the same rules before saving.
export default function EnquiryCorrectionForm({ api, session, enquiry, canSubmitCorrection, onCancel, onSaved }) {
  const details = useMemo(() => enquiry.details || {}, [enquiry.details]);
  const answerable = hasQuestionnaireAnswers(details) || hasIntakeAnswers(details);
  const [forms, setForms] = useState({ loading: answerable, error: "", questionnaire: null, intake: null });
  const [contact, setContact] = useState({ name: enquiry.contact.name || "", email: enquiry.contact.email || "", phone: enquiry.contact.phone || "" });
  const [summary, setSummary] = useState(details.summary || "");
  const [reason, setReason] = useState("");
  const initialIntake = useMemo(() => ({ ...intakeValues(details), travellers: String(details.travellers ?? "") }), [details]);
  const initialAdditional = useMemo(() => intakeAdditionalValues(details), [details]);
  const initialAnswers = useMemo(() => withoutContact(details.answers), [details]);
  const [intake, setIntake] = useState(initialIntake);
  const [additional, setAdditional] = useState(initialAdditional);
  const [answers, setAnswers] = useState(initialAnswers);
  const [issues, setIssues] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!answerable) return undefined;
    let active = true;
    api.get(`/api/agent/inquiries/${enquiry.id}/edit-form`, { responseMode: "data" })
      .then(data => { if (active) setForms({ loading: false, error: "", questionnaire: data.questionnaire, intake: data.intake }); })
      .catch(() => { if (active) setForms({ loading: false, error: "The answers could not load, so only the contact details can be corrected.", questionnaire: null, intake: null }); });
    return () => { active = false; };
  }, [api, enquiry.id, answerable]);

  const model = useMemo(() => forms.questionnaire?.available ? questionnaireModel(details, forms.questionnaire.definition) : null, [details, forms.questionnaire]);
  const intakeDefinition = useMemo(() => forms.intake?.available ? intakeEditDefinition(details, forms.intake.definition) : null, [details, forms.intake]);
  const errorFor = field => issues.find(item => item.field === field)?.message;
  const otherIssues = issues.filter(item => !(model && /^answers\.\d+$/.test(item.field)));

  function answer(id, value) {
    setAnswers(current => applicableAnswers(model, { ...current, [id]: value }));
  }
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setIssues([]);
    const intakeChanged = intakeDefinition && (!same(intake, initialIntake) || !same(additional, initialAdditional));
    const answersChanged = model && !same(answers, initialAnswers);
    try {
      const result = await api.patch(`/api/agent/inquiries/${enquiry.id}`, {
        responseMode: "data",
        json: {
          ...contact,
          ...(summary.trim() ? { summary } : {}),
          ...(intakeChanged ? { intake: { ...intake, travellers: Number(intake.travellers),
            ...(details.intakeSnapshot ? { additionalAnswers: additional } : {}) } } : {}),
          ...(answersChanged ? { answers } : {}),
          reason,
          expectedVersion: enquiry.version,
        },
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      onSaved(result);
    } catch (err) {
      setIssues(err.issues?.length ? err.issues : [{ field: "", message: err.message }]);
    } finally {
      setSaving(false);
    }
  }

  const unavailable = [forms.questionnaire, forms.intake].some(item => item && !item.available);
  return <form className="manual-enquiry-form enquiry-correction-form" onSubmit={submit} aria-busy={saving}>
    {otherIssues.length > 0 && <InlineNotice tone="danger" title="Correction not saved" message={otherIssues.map(item => item.message).join(" ")} dismissible={false}/>}
    <TextField label="Customer name" required maxLength={120} value={contact.name} onChange={event => setContact(value => ({ ...value, name: event.target.value }))}/>
    <div className="manual-enquiry-form__contacts">
      <TextField label="Email address" type="email" maxLength={254} value={contact.email} onChange={event => setContact(value => ({ ...value, email: event.target.value }))}/>
      <TextField label="Phone number" type="tel" maxLength={40} value={contact.phone} onChange={event => setContact(value => ({ ...value, phone: event.target.value }))}/>
    </div>
    <TextareaField label="Enquiry summary" maxLength={4000} value={summary} onChange={event => setSummary(event.target.value)}/>
    {forms.loading && <AnimatedLoadingState layout="list" count={3} title="Loading the submitted questions"/>}
    {forms.error && <InlineNotice tone="warning" title="Answers unavailable" message={forms.error} dismissible={false}/>}
    {unavailable && <InlineNotice tone="neutral" title="Some answers are read-only" message="They were submitted with a questionnaire version that is no longer available." dismissible={false}/>}
    {intakeDefinition && <section className="enquiry-correction-form__section" aria-label="First enquiry">
      <h4>First enquiry</h4>
      <IntakeQuestionFields definition={intakeDefinition} entryType={details.entryType || "general"} form={intake} setForm={setIntake}
        update={event => setIntake(value => ({ ...value, [event.target.name]: event.target.value }))}
        additionalAnswers={additional} setAnswer={(id, value) => setAdditional(current => ({ ...current, [id]: value }))}/>
    </section>}
    {model && model.steps(answers).map(step => {
      const ids = step.questionIds.filter(id => !contactIds.has(id));
      if (!ids.length) return null;
      return <section key={step.id} className="enquiry-correction-form__section" aria-label={step.title}>
        <h4>{step.title}</h4>
        {ids.map(id => {
          const question = model.questionMap[id];
          if (locked.has(id)) return answers[id] === undefined ? null : <dl key={id} className="detail-fields">
            <div><dt>{question.label}</dt><dd>{formatEnquiryAnswer(answers[id])}</dd></div>
          </dl>;
          return <Question key={id} question={question} value={answers[id]} error={errorFor(`answers.${id}`)} onChange={value => answer(id, value)}/>;
        })}
      </section>;
    })}
    <TextareaField label="Reason for correction" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)}/>
    <div className="editor-actions">
      <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
      <Button type="submit" variant="primary" icon="save" loading={saving} loadingLabel={canSubmitCorrection ? "Submitting correction…" : "Saving correction…"}
        disabled={forms.loading || !contact.name.trim() || (!contact.email.trim() && !contact.phone.trim()) || !reason.trim()}>{canSubmitCorrection ? "Send for review" : "Save correction"}</Button>
    </div>
  </form>;
}
