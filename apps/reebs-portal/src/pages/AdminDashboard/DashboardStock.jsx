import React from "react";
import DashboardSummaryCard from "./DashboardSummaryCard";
import {
  faBagShopping,
  faBell,
  faBoxOpen,
  faBoxesStacked,
  faCalendarCheck,
  faGlobe,
  faHandshake,
  faWallet,
} from "../../icons/iconSet";
import { describeStockValuation, formatCount, formatGhs } from "./dashboardViewModel";

// R5: the v1.0.0 dashboard is about stock. Every card opens the Stock view whose
// count it shows, so the two can always be compared.
export default function DashboardStock({ stock }) {
  const { retail, rental, outsourced, website, valuation } = stock;
  return (
    <section className="reebs-dashboard-stock" aria-labelledby="dashboard-stock-heading">
      <div className="reebs-dashboard-stock-head">
        <h2 id="dashboard-stock-heading">Stock at a glance</h2>
        <p>Current figures from Stock, not limited by the period. Water stock is excluded. Each card opens the matching Stock view.</p>
      </div>
      <div className="reebs-dashboard-stock-grid">
        <DashboardSummaryCard icon={faBoxesStacked} label="Stock items" value={formatCount(stock.items)}
          detail="Not archived" href="/admin/inventory" />
        <DashboardSummaryCard icon={faBagShopping} label="Retail" value={formatCount(retail.items)}
          detail={`${formatCount(retail.units)} units on hand`} href="/admin/inventory?scope=shop" />
        <DashboardSummaryCard icon={faCalendarCheck} label="Rentals" value={formatCount(rental.items)}
          detail={`${formatCount(rental.availableToday)} of ${formatCount(rental.capacity)} units free today`}
          href="/admin/inventory?scope=rental" />
        <DashboardSummaryCard icon={faHandshake} label="Outsourced" value={formatCount(outsourced.items)}
          detail="Supplied by partners" href="/admin/inventory?scope=outsourced" />
        <DashboardSummaryCard icon={faBell} label="Low stock" value={formatCount(stock.lowStock)}
          detail="At or below the low-stock limit" href="/admin/inventory?stock=low" tone="warning" />
        <DashboardSummaryCard icon={faBoxOpen} label="Out of stock" value={formatCount(stock.outOfStock)}
          detail="Nothing left on hand" href="/admin/inventory?stock=out" tone="warning" />
        <DashboardSummaryCard icon={faGlobe} label="On the website" value={formatCount(website.shown)}
          detail={`${formatCount(website.hidden)} hidden from the website`} href="/admin/inventory?website=shown" />
        <DashboardSummaryCard icon={faWallet} label="Retail stock value" value={formatGhs(valuation.valueCents)}
          detail={describeStockValuation(valuation)} href="/admin/inventory?scope=shop" tone="finance" />
      </div>
    </section>
  );
}
