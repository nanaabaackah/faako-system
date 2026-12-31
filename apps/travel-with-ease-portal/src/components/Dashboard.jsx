import Button from "./ActionButton.jsx";
import NavigationIcon from "./NavigationIcon.jsx";
import "../styles/dashboard-navigation.css";
import { useEffect, useState } from "react";
import { KpiCard, InlineNotice, AnimatedLoadingState, StatusPill } from "@faako/ui";
import { staffDate, staffDateTime } from "../lib/staffDates.js";
import { travelMoney } from "@faako/ui/travel-document";
import { formatTravelPlanDateRange } from "../lib/travelPlanDraft.js";
import { enquiryNextStep, travelPlanNextStep } from "../lib/nextStep.js";

function useDashboardResource(api, path, enabled, revision) {
  const [result, setResult] = useState({ data: null, state: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setResult({ data: null, state: "loading" });
    Promise.resolve().then(() => api.get(path, { responseMode: "data" }))
      .then(data => { if (active) setResult({ data, state: "ready" }); })
      .catch(() => { if (active) setResult({ data: null, state: "error" }); });
    return () => { active = false; };
  }, [api, path, enabled, revision]);
  return enabled ? result : { data: null, state: "disabled" };
}
function ResourceState({ resource, children }) {
  if (resource.state === "loading") return <AnimatedLoadingState layout="list" count={3} title="Loading…" message={null}/>;
  if (resource.state === "error") return <InlineNotice tone="danger" title="Could not load" message="Use Refresh to try again." />;
  return children;
}
const metricValue = (resource, value) => resource.state === "ready" ? value : "—";
const metricDetail = resource => resource.state === "error" ? "Unavailable" : resource.state === "loading" ? "Loading" : undefined;

function AttentionGroup({ title, total, rows, onMore }) {
  if (!rows.length) return null;
  return <div className="dashboard-attention__group">
    <div className="dashboard-attention__heading"><h3>{title}</h3><span className="dashboard-attention__count">{total}</span>{onMore && total > rows.length && <Button variant="ghost" icon={null} onClick={onMore}>View all</Button>}</div>
    <ul className="dashboard-enquiries">{rows.map(row => <li key={row.key}>
      <button className="dashboard-enquiry-link" type="button" onClick={row.open} aria-label={row.label + ", " + row.next}>
        <span className="dashboard-enquiry-copy"><strong>{row.label}</strong><span>{row.detail}</span></span>
        <span className="dashboard-attention__next">{row.next}<NavigationIcon name="arrow"/></span>
      </button>
    </li>)}</ul>
  </div>;
}
// Records that need a person now, each with the next step. Read-only; every
// destination still enforces its own permissions.
function NeedsAttention({ attention, enquiries, newCount, onNavigate }) {
  const plan = (item, detail) => ({ key: item.reference, label: item.title, detail, next: travelPlanNextStep(item) || "Open",
    open: () => onNavigate(item.stage === "pack" ? "packs" : "plans", { planReference: item.reference }) });
  // A missing group reads as empty rather than breaking the whole dashboard.
  const listed = value => ({ total: Number(value?.total) || 0, items: Array.isArray(value?.items) ? value.items : [] });
  const data = attention.data && Object.fromEntries(["reviews", "responses", "payments", "credit", "closeout", "upcoming"].map(key => [key, listed(attention.data[key])]));
  const groups = [
    { title: "New enquiries", total: newCount, onMore: () => onNavigate("enquiries", { status: "new" }),
      rows: enquiries.filter(item => item.status === "new").slice(0, 5).map(item => ({ key: item.id, label: item.contact?.name || "Traveller",
        detail: item.kind === "package" ? "Package enquiry" : "Personalised trip", next: enquiryNextStep(item), open: () => onNavigate("enquiries", { enquiryId: item.id }) })) },
    data && { title: "Waiting for approval", total: data.reviews.total,
      rows: data.reviews.items.map(item => plan(item, item.stage === "pack" ? "Travel pack" : "Proposal")) },
    data && { title: "Client responses", total: data.responses.total, onMore: () => onNavigate("plans", { status: "changes_requested" }),
      rows: data.responses.items.map(item => plan(item, item.changes_requested ? "Changes requested" : "Accepted")) },
    data && { title: "Payments due", total: data.payments.total,
      rows: data.payments.items.map(item => ({ ...plan(item, travelMoney(item.balanceMinor, item.currency) + " owed" + (item.awaitingDeposit ? " · deposit not received" : "")), next: "Record a payment" })) },
    data && { title: "Credit to resolve", total: data.credit.total,
      rows: data.credit.items.map(item => ({ ...plan(item, travelMoney(item.creditMinor, item.currency) + " paid above the planning fee"), next: "Refund or keep as credit" })) },
    // Finished trips; overdue ones (past automatic completion, something blocks them) first.
    data && { title: "Trips to close out", total: data.closeout.total, onMore: () => onNavigate("plans", { lifecycle: "awaiting_closeout" }),
      rows: data.closeout.items.map(item => ({ ...plan(item, (item.overdue ? "Closeout overdue · " : "") + "Ended " + staffDate(item.end_date)), next: "Close out trip" })) },
    data && { title: "Starting in the next 30 days", total: data.upcoming.total, onMore: () => onNavigate("packs"),
      rows: data.upcoming.items.map(item => plan(item, formatTravelPlanDateRange(item.start_date, item.end_date))) },
  ].filter(Boolean);
  const empty = groups.every(group => !group.rows.length);
  return <section className="dashboard-panel dashboard-attention" aria-labelledby="dashboard-attention">
    <div className="dashboard-section-heading"><h2 id="dashboard-attention">Needs attention</h2></div>
    <ResourceState resource={attention.state === "disabled" ? { state: "ready" } : attention}>
      {empty ? <p>Nothing needs attention right now.</p> : <div className="dashboard-attention__groups">{groups.map(group => <AttentionGroup key={group.title} {...group}/>)}</div>}
    </ResourceState>
  </section>;
}

export default function Dashboard({
  api,
  session,
  onNavigate,
}) {
  const [revision, setRevision] = useState(0);
  const permissions = session.user.permissions || [];
  const canEnquire = permissions.includes("enquiries.read");
  const canEdit = permissions.includes("content.read");
  const canPlans = permissions.includes("plans.read");
  const canEmail = permissions.includes("templates.manage");
  const canFeedback = permissions.includes("feedback.read");
  const feedbackSummary = useDashboardResource(api, "/api/agent/feedback/summary", canFeedback, revision);
  const failedEmails = useDashboardResource(api, "/api/agent/communications?status=failed&limit=5", canEmail, revision);
  const planSummary = useDashboardResource(api, "/api/agent/travel-plans/summary", canPlans, revision);
  const attention = useDashboardResource(api, "/api/agent/travel-plans/attention", canPlans, revision);
  const enquiriesResource = useDashboardResource(api, "/api/agent/inquiries", canEnquire, revision);
  const summaryResource = useDashboardResource(api, "/api/agent/inquiries/summary", canEnquire, revision);
  const contentResource = useDashboardResource(api, "/api/agent/content", canEdit, revision);
  const publicationResource = useDashboardResource(api, "/api/agent/content/publication-jobs", canEdit, revision);
  const enquiries = enquiriesResource.data?.items || [];
  const closeout = { awaiting: planSummary.data?.lifecycle?.awaiting_closeout ?? 0, overdue: planSummary.data?.lifecycle?.overdue ?? 0 };
  const drafts = (contentResource.data?.items || []).filter(item => item.draft_revision_id && item.draft_revision_id !== item.published_revision_id);
  const jobs = publicationResource.data?.items || [];
  const latest = jobs[0];
  const quickActions = [
    { allowed: canPlans, destination: "plans", label: "Proposals" },
    { allowed: canPlans, destination: "packs", label: "Travel Packs" },
    { allowed: canEdit, destination: "content", label: "Website content" },
  ].filter(action => action.allowed);
  return (
    <div className="dashboard twe-operations-dashboard">
      {(canEnquire || canEdit || canPlans || canEmail) && <div className="dashboard-toolbar">
        <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Refresh</Button>
      </div>}
      {(canPlans || canEnquire) && <NeedsAttention attention={attention} enquiries={canEnquire ? enquiries : []} newCount={summaryResource.data?.counts?.new ?? 0} onNavigate={onNavigate}/>}
      <div className="dashboard-metrics" aria-label="Workspace indicators">
        {canEnquire && (
          <>
            <button type="button" className="twe-kpi-link" onClick={() => onNavigate("enquiries", { status: "new" })} aria-label="Open new enquiries">
            <KpiCard
              label="New enquiries"
              value={metricValue(summaryResource, summaryResource.data?.counts?.new ?? "—")}
              detail={metricDetail(summaryResource)}
              tone="warning"
            />
            </button>
            <button type="button" className="twe-kpi-link" onClick={() => onNavigate("enquiries", { status: "contacted" })} aria-label="Open contacted enquiries">
            <KpiCard
              label="Contacted"
              value={metricValue(summaryResource, summaryResource.data?.counts?.contacted ?? "—")}
              detail={metricDetail(summaryResource)}
              
              tone="info"
            />
            </button>
          </>
        )}
        {canEdit && (
          <>
            <button type="button" className="twe-kpi-link" onClick={() => onNavigate("content", { view: "drafts" })} aria-label="Open website drafts">
            <KpiCard
              label="Pages with drafts"
              value={metricValue(contentResource, drafts.length)}
              detail={metricDetail(contentResource)}
            />
            </button>
            <button type="button" className="twe-kpi-link metric-word" onClick={() => onNavigate("content", { view: "publication" })} aria-label="Open publication history">
            <KpiCard
              className="metric-word"
              label="Latest publication"
              value={metricValue(publicationResource, latest?.status || "No requests")}
              detail={metricDetail(publicationResource)}
            />
            </button>
          </>
        )}
      </div>
      {canPlans && <section className="dashboard-panel" aria-labelledby="dashboard-travel-plans">
        <div className="dashboard-section-heading"><h2 id="dashboard-travel-plans">Travel Plans</h2></div>
        <div className="dashboard-metrics" aria-label="Travel Plan indicators">
          {[
            { label: "Proposals", stage: "proposal", destination: "plans" },
            { label: "Accepted proposals", stage: "proposal", destination: "plans", status: "accepted", tone: "success" },
            { label: "Travel Packs", stage: "pack", destination: "packs" },
            { label: "Packs sent", stage: "pack", destination: "packs", status: "delivered", tone: "success" },
          ].map(metric => <button key={metric.label} type="button" className="twe-kpi-link" aria-label={`Open ${metric.label.toLowerCase()}`} onClick={() => onNavigate(metric.destination, metric.status ? { status: metric.status } : {})}>
            <KpiCard label={metric.label} value={metricValue(planSummary, metric.status ? (planSummary.data?.[metric.stage]?.statuses?.[metric.status] ?? 0) : (planSummary.data?.[metric.stage]?.total ?? 0))} detail={metricDetail(planSummary)} tone={metric.tone}/>
          </button>)}
          <button type="button" className="twe-kpi-link" aria-label="Open trips awaiting closeout" onClick={() => onNavigate("plans", { lifecycle: "awaiting_closeout" })}>
            <KpiCard label="Awaiting closeout" value={metricValue(planSummary, closeout.awaiting)}
              detail={metricDetail(planSummary) || (closeout.overdue ? closeout.overdue + " overdue" : undefined)} tone={closeout.overdue ? "danger" : closeout.awaiting ? "warning" : undefined}/>
          </button>
        </div>
      </section>}
      {canFeedback && <section className="dashboard-panel" aria-labelledby="dashboard-feedback">
        <div className="dashboard-section-heading"><h2 id="dashboard-feedback">Traveller feedback</h2></div>
        <div className="dashboard-metrics" aria-label="Feedback indicators">
          {[
            { label: "Average rating", value: feedbackSummary.data?.averageRating == null ? "—" : feedbackSummary.data.averageRating.toFixed(1) + " / 5", view: "all" },
            { label: "Response rate", value: feedbackSummary.data?.responseRate == null ? "—" : Math.round(feedbackSummary.data.responseRate) + "%", view: "all" },
            { label: "Awaiting approval", value: feedbackSummary.data?.awaitingApproval ?? 0, view: "awaiting_approval", tone: feedbackSummary.data?.awaitingApproval ? "warning" : undefined },
            { label: "Needs follow-up", value: feedbackSummary.data?.followUp ?? 0, view: "follow_up", tone: feedbackSummary.data?.followUp ? "danger" : undefined },
          ].map(metric => <button key={metric.label} type="button" className="twe-kpi-link" aria-label={"Open feedback: " + metric.label.toLowerCase()} onClick={() => onNavigate("feedback", { view: metric.view })}>
            <KpiCard label={metric.label} value={metricValue(feedbackSummary, metric.value)} detail={metricDetail(feedbackSummary)} tone={metric.tone}/>
          </button>)}
        </div>
      </section>}
      {canEmail && <section className="dashboard-panel" aria-labelledby="dashboard-email-history">
        <div className="dashboard-section-heading"><h2 id="dashboard-email-history">Failed email delivery</h2><Button type="button" variant="secondary" onClick={() => onNavigate("templates", { view: "history", status: "failed" })}>View failed emails</Button></div>
        <ResourceState resource={failedEmails}>
          {failedEmails.data?.items?.length ? <ul className="dashboard-failed-emails">
            {failedEmails.data.items.map(item => <li key={item.id}>
              <div className="dashboard-failed-email-row">
                <span className="dashboard-enquiry-copy"><strong>{item.subject}</strong><small>{item.recipient_email}</small></span>
                <StatusPill tone="danger">Failed</StatusPill>
              </div>
            </li>)}
          </ul> : <p>No failed emails.</p>}
        </ResourceState>
      </section>}
      <div className="dashboard-columns">
        {canEnquire && (
          <section className="dashboard-panel">
            <div className="dashboard-section-heading">
              <h2>Recent enquiries</h2>
              <Button variant="secondary" onClick={() => onNavigate("enquiries")}>
                View all
              </Button>
            </div>
            <ResourceState resource={enquiriesResource}>
            {enquiries.length ? (
              <ul className="dashboard-enquiries">
                {enquiries.slice(0, 5).map((item) => (
                  <li key={item.id}>
                    <button className="dashboard-enquiry-link" type="button" onClick={() => onNavigate("enquiries", { enquiryId: item.id })} aria-label={`Open enquiry from ${item.contact.name || "Traveller"}`}>
                      <span className="dashboard-enquiry-copy"><strong>{item.contact.name || "Traveller"}</strong>
                      <span>
                        {item.kind === "package"
                          ? "Package enquiry"
                          : item.kind === "personalised"
                            ? "Personalised trip"
                            : "Estimator enquiry"}
                      </span></span>
                      <StatusPill tone={item.status === "new" ? "warning" : item.status === "contacted" ? "info" : "neutral"}>{item.status}</StatusPill>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No enquiries yet.</p>
            )}
            </ResourceState>
          </section>
        )}
        {canEdit && <section className="dashboard-panel dashboard-publications">
          <div className="dashboard-section-heading"><h2>Publication activity</h2>
            <Button variant="secondary" onClick={() => onNavigate("content", { view: "publication" })}>View history</Button>
          </div>
          <ResourceState resource={publicationResource}>
            {jobs.length ? <ul className="dashboard-publication-list">
              {jobs.slice(0, 4).map((job, index) => <li key={job.reference || index}>
                <NavigationIcon name="content"/>
                <span>{index === 0 ? "Latest publication" : "Previous publication"}
                  {job.created_at && <small><time dateTime={job.created_at}>{staffDateTime(job.created_at)}</time></small>}
                </span>
                <StatusPill tone={["succeeded","success","completed","published"].includes(job.status) ? "success" : ["failed","error"].includes(job.status) ? "danger" : "neutral"}>{job.status}</StatusPill>
              </li>)}
            </ul> : <p>No publication requests yet.</p>}
          </ResourceState>
        </section>}
      </div>
      {quickActions.length > 0 && <section className="dashboard-panel dashboard-actions twe-quick-actions" data-tour="dashboard-quick-actions">
          <h2>Quick actions</h2>
          {quickActions.map(action => <button key={action.destination} type="button" onClick={() => onNavigate(action.destination)}><strong>{action.label}</strong><NavigationIcon name={action.destination}/></button>)}
        </section>}
      {canEdit && (
        <section className="dashboard-panel">
          <div className="dashboard-section-heading">
            <h2>Content to review</h2>
            <Button
              variant="secondary"
              onClick={() => onNavigate("content")}
            >
              Open editor
            </Button>
          </div>
          <ResourceState resource={contentResource}>
          {drafts.length ? (
            <ul className="dashboard-drafts">
              {drafts.map((item) => (
                <li key={item.id || item.slug}>
                  <button className="dashboard-draft-link" type="button" onClick={() => onNavigate("content", { page: item.slug === "testimonials" ? "home" : item.slug })}><span><strong>{item.slug.replaceAll("-", " ").replace(/^./, letter => letter.toUpperCase())}</strong><small>Draft version {item.version}</small></span>
                  <StatusPill tone="neutral">Awaiting publication</StatusPill><NavigationIcon name="arrow"/></button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No drafts to review.</p>
          )}
          </ResourceState>
        </section>
      )}
    </div>
  );
}
