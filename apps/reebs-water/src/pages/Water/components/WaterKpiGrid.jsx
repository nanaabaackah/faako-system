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
  return (
    <section id="water-overview" tabIndex={-1} aria-label="Water overview" className="water-module-kpi-stack">
      <div className="water-module-kpi-toolbar">
        <div className="water-module-kpi-toolbar-copy">
          <p className="water-module-kpi-label">{periodLabel}</p>
          <span>{stockPeriodDetail}</span>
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
          <span>{canViewFinance ? `Live value ${formatOptionalCurrency(liveSummary.inventoryValue)}` : "Live Water inventory"}</span>
        </article>
        <article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Water orders</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faReceipt} />
            <strong>{salesCount}</strong>
          </div>
          <span>{unpaidOrderCount} open{overdueOrders ? ` · ${overdueOrders.length} overdue` : ""}</span>
        </article>
        {canViewFinance ? <><article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Water revenue</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faReceipt} />
            <strong>{formatCurrency(trackingSummary.revenue)}</strong>
          </div>
          <span>{soldDetail ?? `${trackingSummary.unitsSold} packs sold`}</span>
        </article>
        <article className="water-module-kpi bubble-card">
          <p className="water-module-kpi-label">Water net profit</p>
          <div className="water-module-kpi-value">
            <AppIcon icon={faChartLine} />
            <strong>{formatOptionalCurrency(trackingSummary.netProfit)}</strong>
          </div>
          <span>After Water stock costs and extra expenses</span>
        </article>
        </> : null}
        {expanded && canViewFinance && <>
          <article className="water-module-kpi bubble-card">
            <p className="water-module-kpi-label">Payments collected</p>
            <div className="water-module-kpi-value"><AppIcon icon={faMoneyCheckDollar} /><strong>{formatCurrency(trackingSummary.cashCollected)}</strong></div>
            <span>Verified collections received in this period</span>
          </article>
          <article className="water-module-kpi bubble-card">
            <p className="water-module-kpi-label">Balance outstanding</p>
            <div className="water-module-kpi-value"><AppIcon icon={faReceipt} /><strong>{formatCurrency(liveSummary.outstandingBalance)}</strong></div>
            <span>Live uncollected cash, MoMo and credit</span>
          </article>
        </>}
      </section>

      {canViewFinance ? (
        <section className="water-module-finance-breakdown" aria-labelledby="water-finance-breakdown-title">
          <div className="water-module-finance-breakdown__heading">
            <AppIcon icon={faMoneyCheckDollar} aria-hidden="true" />
            <div>
              <p className="water-module-kpi-label">Water finance detail</p>
              <h2 id="water-finance-breakdown-title">Cash, credit and cost breakdown</h2>
            </div>
          </div>
          <dl>
            <div><dt>Gross profit</dt><dd>{formatOptionalCurrency(trackingSummary.grossProfit)}</dd></div>
            <div><dt>Water stock costs</dt><dd>{formatOptionalCurrency(trackingSummary.costOfGoodsSold)}</dd></div>
            <div><dt>Extra expenses</dt><dd>{formatCurrency(trackingSummary.extraExpenses)}</dd></div>
            <div><dt>Cash position</dt><dd>{formatOptionalCurrency(trackingSummary.cashPosition)}</dd></div>
            <div><dt>Current outstanding balance</dt><dd>{formatCurrency(liveSummary.outstandingBalance)}</dd></div>
            {overdueOrders ? <div><dt>Overdue balance</dt><dd>{formatCurrency(overdueBalance)} · {overdueOrders.length} orders</dd></div> : null}
            <div><dt>Pay-later outstanding</dt><dd>{formatCurrency(liveSummary.outstandingCredit)} · {totalCreditCount} sales</dd></div>
            <div><dt>Cash sales</dt><dd>{formatCurrency(trackingSummary.cashSalesTotal)} · {formatCurrency(trackingSummary.pendingCash)} pending</dd></div>
            <div><dt>MoMo sales</dt><dd>{formatCurrency(trackingSummary.momoSalesTotal)} · {formatCurrency(trackingSummary.pendingMomo)} pending</dd></div>
            <div><dt>Collected by payment date</dt><dd>{formatCurrency(trackingSummary.cashCollected)}</dd></div>
            <div><dt>Mobile Money collected</dt><dd>{formatCurrency(trackingSummary.momoCollections)}</dd></div>
            <div><dt>Legacy paid, not verified collections</dt><dd>{formatCurrency(trackingSummary.legacyPaidTotal)} · {trackingSummary.legacyPaidSaleCount} sales</dd></div>
          </dl>
        </section>
      ) : null}
    </section>
  );
}
