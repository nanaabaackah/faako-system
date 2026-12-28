// Staff corrections of submitted enquiry answers. The API validates with these
// helpers and the CMS renders with them, so both follow the questionnaire
// version the enquiry was submitted under. Safe for the CMS to import.
import {
  QUESTIONNAIRE_VERSION, applicableQuestionIds, branching, questionnaireRoute, questionnaireSteps, questions,
} from "./questionnaires/index.js";
import { detailedApplicableIds, detailedRoute } from "./questionnaires/configuration.js";
import {
  configuredQuestionnaireSnapshot, detailedQuestionMap, validateAnswers, validatedQuestionnaireSnapshot,
} from "./questionnaire-validation.js";
import { INTAKE_CORE_FIELDS } from "./intake-definition.js";

// The service type is fixed once submitted; every other answer may be corrected.
export const LOCKED_QUESTION_IDS = Object.freeze([branching.serviceRouterQuestionId, branching.notSureQuestionId]);
export const CONTACT_QUESTION_IDS = Object.freeze({ name: "476632894", phone: "1078451195", email: "214964047" });
export const EDITABLE_INTAKE_FIELDS = Object.freeze(["enquiryType", "destination", "travelTimeframe", "travellers", "budget"]);
const contactIds = new Set(Object.values(CONTACT_QUESTION_IDS));
const CMS_VERSION = /^cms\.([1-9]\d{0,9})$/;

export function hasQuestionnaireAnswers(details = {}) {
  return Boolean(details.questionnaireId && typeof details.questionnaireVersion === "string"
    && details.answers && typeof details.answers === "object" && !Array.isArray(details.answers));
}

// null = the built-in questionnaire, a number = a CMS version, undefined = an
// older version that cannot be reconstructed, so its answers stay read-only.
export function questionnaireDefinitionVersion(details = {}) {
  if (details.questionnaireVersion === QUESTIONNAIRE_VERSION) return null;
  const match = String(details.questionnaireVersion || "").match(CMS_VERSION);
  return match ? Number(match[1]) : undefined;
}

export function hasIntakeAnswers(details = {}) {
  return ["website_intake", "website_progressive_enquiry"].includes(details.source) && typeof details.destination === "string";
}

// A service that came with the link hides the routing questions, so their
// absence from the submitted questions shows it was part of the context.
export function answeredContext(details = {}) {
  const preset = Boolean(details.selectedServiceId && details.selectedServiceTitle)
    && !(details.applicableQuestionIds || []).includes(branching.serviceRouterQuestionId);
  return {
    ...(preset ? { serviceId: details.selectedServiceId, serviceTitle: details.selectedServiceTitle } : {}),
    ...(details.selectedPackageId && details.selectedPackageTitle ? { packageId: details.selectedPackageId, packageTitle: details.selectedPackageTitle } : {}),
  };
}

export function questionnaireModel(details = {}, definition = null) {
  const context = answeredContext(details);
  if (!definition) return {
    context, definition: null, questionMap: questions,
    applicable: answers => [...applicableQuestionIds(context, answers)],
    steps(answers) {
      const route = questionnaireRoute(context, answers);
      const ids = new Set(applicableQuestionIds(context, answers));
      return questionnaireSteps.filter(step => step.routes.includes("all") || step.routes.includes(route))
        .map(step => ({ id: step.id, title: step.title, questionIds: step.questionIds.filter(id => ids.has(id)) }))
        .filter(step => step.questionIds.length);
    },
  };
  return {
    context, definition, questionMap: detailedQuestionMap(definition),
    applicable: answers => [...detailedApplicableIds(definition, context, answers)],
    steps(answers) {
      const route = detailedRoute(context, answers);
      const ids = new Set(detailedApplicableIds(definition, context, answers));
      return definition.steps.filter(step => step.routes.includes(route))
        .map(step => ({ id: step.id, title: step.title, questionIds: step.questionIds.filter(id => ids.has(id)) }))
        .filter(step => step.questionIds.length);
    },
  };
}

// Drops answers to questions the current answers no longer show.
export function applicableAnswers(model, answers) {
  const ids = new Set(model.applicable(answers));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => ids.has(id)));
}

// The questionnaire repeats the contact details; keep them in step.
export function withContactAnswers(model, answers, contact) {
  const next = Object.fromEntries(Object.entries(answers).filter(([id]) => !contactIds.has(id)));
  const shown = new Set(model.applicable(next));
  for (const [field, id] of Object.entries(CONTACT_QUESTION_IDS)) if (shown.has(id) && contact[field]) next[id] = contact[field];
  return next;
}

export function syncedContactAnswers(answers, contact) {
  const next = { ...answers };
  for (const [field, id] of Object.entries(CONTACT_QUESTION_IDS)) {
    if (!Object.hasOwn(next, id)) continue;
    if (contact[field]) next[id] = contact[field];
    else delete next[id];
  }
  return next;
}

const sameValue = (left, right) => JSON.stringify(left ?? "") === JSON.stringify(right ?? "");

export function questionnaireEditIssues(details, model, answers, contact) {
  const issues = [];
  const stored = details.answers || {};
  for (const id of LOCKED_QUESTION_IDS) {
    if (!sameValue(answers[id], stored[id])) issues.push({ code: "custom", path: ["answers", id], message: "The service type can't be changed in a correction." });
  }
  const data = { entryType: details.entryType || "general", context: model.context, answers, contact };
  validateAnswers(data, { addIssue: issue => issues.push(issue) }, model.applicable(answers), model.questionMap);
  // A removed email or phone is checked with the contact details instead.
  return issues.filter(issue => !(issue.path[0] === "answers" && contactIds.has(issue.path[1]) && answers[issue.path[1]] === undefined));
}

export function questionnaireSnapshot(details, model, answers) {
  const data = { questionnaireId: details.questionnaireId, questionnaireVersion: details.questionnaireVersion, context: model.context, answers };
  return model.definition ? configuredQuestionnaireSnapshot(data, model.definition) : validatedQuestionnaireSnapshot(data);
}

export function intakeValues(details = {}) {
  return Object.fromEntries(EDITABLE_INTAKE_FIELDS.map(id => [id, details[id] ?? ""]));
}

export function intakeAdditionalValues(details = {}) {
  return Object.fromEntries((details.intakeSnapshot?.additional || []).map(field => [field.id, field.answer]));
}

// The labels the visitor saw, or the built-in fields for older enquiries.
export function intakeEditDefinition(details = {}, definition = null) {
  const core = (definition?.core || INTAKE_CORE_FIELDS)
    .filter(field => EDITABLE_INTAKE_FIELDS.includes(field.id) && !(field.id === "budget" && details.entryType === "package"));
  return { core, additional: definition?.additional || [] };
}

export function intakeSnapshotWith(details, definition, additional) {
  return {
    ...details.intakeSnapshot,
    core: definition.core.filter(field => field.id !== "budget" || details.entryType !== "package").map(field => ({
      id: field.id, label: field.label, ...(field.options ? { selectedOption: field.options.find(option => option.value === details[field.id]) || null } : {}),
    })),
    additional,
  };
}

const contactLabels = { name: "Customer name", email: "Email address", phone: "Phone number" };
const optionLabel = (field, value) => field?.options?.find(option => option.value === value)?.label || value;

// Before and after for each changed field, labelled as the visitor saw it.
export function correctionChanges(before, after) {
  const changes = [];
  const push = (key, label, from, to) => { if (!sameValue(from, to)) changes.push({ key, label, before: from ?? "", after: to ?? "" }); };
  for (const [field, label] of Object.entries(contactLabels)) push(`contact.${field}`, label, before.contact?.[field], after.contact?.[field]);
  const was = before.details || {};
  const now = after.details || {};
  push("summary", "Enquiry summary", was.summary, now.summary);
  for (const id of EDITABLE_INTAKE_FIELDS) {
    const field = INTAKE_CORE_FIELDS.find(item => item.id === id);
    const label = now.intakeSnapshot?.core?.find(item => item.id === id)?.label || field.label;
    const show = value => value === undefined || value === null || value === "" ? "" : String(optionLabel(field, value));
    push(`intake.${id}`, label, show(was[id]), show(now[id]));
  }
  const additional = list => new Map((list || []).map(field => [field.id, field]));
  const oldAdditional = additional(was.intakeSnapshot?.additional);
  const newAdditional = additional(now.intakeSnapshot?.additional);
  const shown = field => field ? (field.options?.length ? field.options.map(option => option.label) : field.answer) : "";
  for (const id of new Set([...oldAdditional.keys(), ...newAdditional.keys()])) {
    push(`intake.${id}`, (newAdditional.get(id) || oldAdditional.get(id)).label, shown(oldAdditional.get(id)), shown(newAdditional.get(id)));
  }
  const ids = [...new Set([...(now.applicableQuestionIds || []), ...(was.applicableQuestionIds || []), ...Object.keys(now.answers || {}), ...Object.keys(was.answers || {})])];
  for (const id of ids.filter(item => !contactIds.has(item))) {
    const label = now.questionSnapshots?.[id]?.label || was.questionSnapshots?.[id]?.label || `Question ${id}`;
    push(`answers.${id}`, label, was.answers?.[id], now.answers?.[id]);
  }
  return changes;
}
