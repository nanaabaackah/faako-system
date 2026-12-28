import React from "react";
import { Link } from "react-router-dom";
import AppIcon from "../../components/Icon/Icon";
import { faChevronRight } from "../../icons/iconSet";

export default function DashboardSummaryCard({ icon, label, value, detail, href, tone = "default" }) {
  return (
    <Link className={`bubble-card reebs-dashboard-summary-card is-${tone}`} to={href}>
      <span className="reebs-dashboard-summary-icon"><AppIcon icon={icon} size={22} /></span>
      <span className="reebs-dashboard-summary-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </span>
      <span className="reebs-dashboard-card-action" aria-hidden="true"><AppIcon icon={faChevronRight} size={20} /></span>
    </Link>
  );
}
