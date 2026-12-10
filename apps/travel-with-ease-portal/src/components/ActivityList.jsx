import NavigationIcon from "./NavigationIcon.jsx";
import "../styles/activity.css";

const label = (value) =>
  String(value || "Activity")
    .replaceAll("_", " ")
    .replaceAll(".", " · ");
const date = (value) => (value ? new Date(value).toLocaleString() : "—");

export default function ActivityList({
  items,
  title = "Activity history",
  emptyTitle = "No matching activity",
  emptyMessage = "Try a wider date range or another category.",
  renderAction,
}) {
  const details = (row) => (
    <div className="activity-details">
      <dl>
        <dt>Actor</dt>
        <dd>{row.actorName || "System"}</dd>
        {row.affectedName && <><dt>Affected account</dt><dd>{row.affectedName}</dd></>}
        {row.previous_role && <>
          <dt>Role change</dt>
          <dd>{label(row.previous_role)} → {label(row.next_role)}</dd>
          <dt>Approval reference</dt>
          <dd>{row.approval_reference}</dd>
        </>}
        {row.reference && <><dt>Reference</dt><dd>{row.reference}</dd></>}
      </dl>
      {row.technicalDetails && <details className="twe-admin-disclosure"><summary><span>Technical details</span><NavigationIcon name="arrow"/></summary><div className="twe-admin-disclosure-body"><dl>{Object.entries(row.technicalDetails).filter(([,value])=>value).map(([key,value])=><div key={key}><dt>{label(key)}</dt><dd><code>{value}</code></dd></div>)}</dl></div></details>}
      {renderAction?.(row)}
    </div>
  );
  return (
    <div className="activity-results">
      <div className="twe-activity-list" role="list" aria-label={title}>
        {items.length ? items.map(row => (
          <details className="twe-admin-disclosure twe-activity-record" role="listitem" key={row.reference || row.id}>
            <summary>
              <span className="twe-activity-action"><NavigationIcon name="content"/><strong>{label(row.action)}</strong></span>
              <time dateTime={row.created_at}>{date(row.created_at)}</time>
              <NavigationIcon name="arrow"/>
            </summary>
            <div className="twe-admin-disclosure-body">{details(row)}</div>
          </details>
        )) : <div className="activity-empty"><strong>{emptyTitle}</strong>{emptyMessage && <p>{emptyMessage}</p>}</div>}
      </div>
    </div>
  );
}
