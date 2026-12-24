export default function WaterOrdersSummary({ orders, loading, formatCurrency }) {
  const totals = orders.reduce((sum, order) => ({
    value: sum.value + Number(order.totalAmount || 0),
    outstanding: sum.outstanding + Number(order.balanceDueCents || 0),
    open: sum.open + (Number(order.balanceDueCents) > 0 ? 1 : 0),
  }), { value: 0, outstanding: 0, open: 0 });
  return <section aria-label="Water order summary" aria-busy={loading}>
    <p className="water-module-inline-note">All Water products · current search and status filters. Order value is not cash received.</p>
    <div className="water-module-kpis">
      {[["Orders", orders.length], ["Order value", formatCurrency(totals.value)],
        ["Outstanding", formatCurrency(totals.outstanding)], ["Open orders", totals.open]].map(([label, value]) => (
        <article key={label} className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">{label}</p>
          <div className="water-module-kpi-value"><strong>{loading ? "—" : value}</strong></div>
        </article>
      ))}
    </div>
  </section>;
}
