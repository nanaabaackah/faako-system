import { SelectField } from "@faako/ui";
import { AppIcon } from "../../../components/AppIcon.jsx";
import {
  faBoxesStacked,
  faChartLine,
  faMoneyCheckDollar,
  faReceipt,
} from "../../../icons/iconSet.js";

export default function WaterKpiGrid({
  liveSummary,
  trackingSummary,
  salesCount,
  unpaidOrderCount,
  totalCreditCount,
  stockPeriodFilter,
  setStockPeriodFilter,
  stockPeriodOptions,
  stockPeriodDetail,
  formatCurrency,
  formatOptionalCurrency,
  canViewFinance,
  expanded = false,
  periodLabel = "Stock period",
  periodAriaLabel = "Select water stock period",
  stockByProduct = null,
  soldDetail,
  overdueOrders = null,
}) {
  const overdueBalance = (overdueOrders || []).reduce((sum, order) => sum + Number(order.balanceDueCents || 0), 0);
  const count = (value, one, many = `${one}s`) => `${Number(value) || 0} ${Number(value) === 1 ? one : many}`;
  const withPending = (total, pending) => Number(pending) > 0 ? `${formatCurrency(total)} · ${formatCurrency(pending)} pending` : formatCurrency(total);
  return (
    <section id="water-overview" tabIndex={-1} aria-label="Water overview" className="water-module-kpi-stack">
      <div className="water-module-kpi-toolbar">
        <div className="water-module-kpi-toolbar-copy">
          <p className="water-module-visually-hidden">{periodLabel}</p>
          {stockPeriodDetail ? <span>{stockPeriodDetail}</span> : null}
        </div>
        <SelectField
          ariaLabel={periodAriaLabel}
          fieldClassName="water-module-stock-period-field"
          value={stockPeriodFilter}
          onChange={(event) => setStockPeriodFilter(String(event.target.value))}
        >
          {stockPeriodOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectField>
      </div>

      <section className={`water-module-kpis${expanded ? " water-module-kpis--dashboard" : ""}`} aria-label="Water business summary">
        <article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">In stock</p>
          {stockByProduct ? (
            // Pack sizes differ, so stock is shown per product and never added up.
            <ul className="water-module-kpi-stock-list">
              {stockByProduct.map((item) => <li key={item.key}>
                <span>{item.name}</span>
                <strong>{item.stockOnHand}</strong>
              </li>)}
            </ul>
          ) : (
            <div className="water-module-kpi-value">
              <AppIcon icon={faBoxesStacked} />
              <strong>{liveSummary.stockOnHand}</strong>
            </div>
          )}
          {canViewFinance ? <span>Value {formatOptionalCurrency(liveSummary.inventoryValue)}</span> : null}
        </article>
        <article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Orders</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faReceipt} />
            <strong>{salesCount}</strong>
          </div>
          <span>{unpaidOrderCount} open{overdueOrders ? ` · ${overdueOrders.length} overdue` : ""}</span>
        </article>
        {canViewFinance ? <><article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Revenue</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faReceipt} />
            <strong>{formatCurrency(trackingSummary.revenue)}</strong>
          </div>
          {soldDetail ?? (Number.isFinite(Number(trackingSummary.unitsSold)) && trackingSummary.unitsSold !== null && trackingSummary.unitsSold !== undefined
            ? <span>{trackingSummary.unitsSold} {Number(trackingSummary.unitsSold) === 1 ? "pack" : "packs"} sold</span> : null)}
        </article>
        <article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Net profit</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faChartLine} />
            <strong>{formatOptionalCurrency(trackingSummary.netProfit)}</strong>
          </div>
          <span>After stock costs and expenses</span>
        </article>
        </> : null}
        {expanded && canViewFinance && <>
          <article className="water-module-kpi bubble-card">
            <p className="water-module-kpi-label">Collected</p>
            <div className="water-module-kpi-value"><AppIcon icon={faMoneyCheckDollar} /><strong>{formatCurrency(trackingSummary.cashCollected)}</strong></div>
            <span>Received this period</span>
          </article>
          <article className="water-module-kpi bubble-card">
            <p className="water-module-kpi-label">Outstanding</p>
            <div className="water-module-kpi-value"><AppIcon icon={faReceipt} /><strong>{formatCurrency(liveSummary.outstandingBalance)}</strong></div>
            <span>Owed today</span>
          </article>
        </>}
      </section>

      {canViewFinance ? (
        <section className="water-module-finance-breakdown" aria-labelledby="water-finance-breakdown-title">
          <h2 id="water-finance-breakdown-title" className="water-section-title">Finance detail</h2>
          <dl>
            <div><dt>Gross profit</dt><dd>{formatOptionalCurrency(trackingSummary.grossProfit)}</dd></div>
            <div><dt>Stock costs</dt><dd>{formatOptionalCurrency(trackingSummary.costOfGoodsSold)}</dd></div>
            <div><dt>Extra expenses</dt><dd>{formatCurrency(trackingSummary.extraExpenses)}</dd></div>
            <div><dt>Cash position</dt><dd>{formatOptionalCurrency(trackingSummary.cashPosition)}</dd></div>
            {expanded ? null : <div><dt>Outstanding</dt><dd>{formatCurrency(liveSummary.outstandingBalance)}</dd></div>}
            {overdueOrders ? <div><dt>Overdue balance</dt><dd>{formatCurrency(overdueBalance)} · {count(overdueOrders.length, "order")}</dd></div> : null}
            <div><dt>Pay-later outstanding</dt><dd>{formatCurrency(liveSummary.outstandingCredit)} · {count(totalCreditCount, "order")}</dd></div>
            <div><dt>Cash sales</dt><dd>{withPending(trackingSummary.cashSalesTotal, trackingSummary.pendingCash)}</dd></div>
            <div><dt>MoMo sales</dt><dd>{withPending(trackingSummary.momoSalesTotal, trackingSummary.pendingMomo)}</dd></div>
            {expanded ? null : <div><dt>Collected</dt><dd>{formatCurrency(trackingSummary.cashCollected)}</dd></div>}
            <div><dt>Mobile Money collected</dt><dd>{formatCurrency(trackingSummary.momoCollections)}</dd></div>
            {Number(trackingSummary.legacyPaidSaleCount) > 0 ? <div><dt>Marked paid, not verified</dt><dd>{formatCurrency(trackingSummary.legacyPaidTotal)} · {count(trackingSummary.legacyPaidSaleCount, "order")}</dd></div> : null}
          </dl>
        </section>
      ) : null}
    </section>
  );
}
