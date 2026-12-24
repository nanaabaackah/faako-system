import { Link } from "react-router-dom";
import { ArrowRight2 } from "iconsax-react";
import { AppIcon } from "../../../components/AppIcon.jsx";
import { describeOrderItems } from "../waterOrderDisplay.js";

export default function WaterDashboardActivity({ orders, stockByProduct, periodLabel, formatCurrency, formatDate }) {
  const recent = [...orders].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime()).slice(0, 5);
  return (
    <section className="water-dashboard-activity" aria-label="Water operations overview">
      <article className="admin-card bubble-card water-dashboard-panel">
        <header><h2>Recent orders</h2><Link className="water-dashboard-open" to="/orders" aria-label="Open Water orders" title="Open Water orders"><AppIcon icon={ArrowRight2} /></Link></header>
        {recent.length ? <ul className="water-dashboard-orders">{recent.map((order) => <li key={order.orderId}>
          <div><strong>{order.customerName || "Walk-in"}</strong><small>{formatDate(order.date)} · {describeOrderItems(order)}</small></div>
          <strong>{formatCurrency(order.totalAmount)}</strong>
        </li>)}</ul> : <p>No Water orders in this period.</p>}
      </article>
      <article className="admin-card bubble-card water-dashboard-panel">
        <header><h2>Stock overview</h2><Link className="water-dashboard-open" to="/stock" aria-label="Open Water stock" title="Open Water stock"><AppIcon icon={ArrowRight2} /></Link></header>
        <p>All Water products · {periodLabel}</p>
        <dl className="water-dashboard-stock">
          {stockByProduct.map((item) => <div key={item.key}>
            <dt>{item.name}</dt>
            <dd>{item.stockOnHand} in stock · {item.unitsSold} sold · {item.unitsRestocked} restocked{item.adjustmentUnits ? ` · ${item.adjustmentUnits} corrected` : ""}</dd>
          </div>)}
        </dl>
      </article>
    </section>
  );
}
