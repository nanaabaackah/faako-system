import { convertAmountToGhs, roundDisplayAmount } from "../../shared/displayCurrency.js";

const OPEN_STATUSES = new Set(["PENDING", "SCHEDULED", "OVERDUE"]);
const FIGURES = ["paidRevenue", "paidExpenses", "openReceivables", "pendingPayables"];
const figureFor = ({ type, status }) => {
  if (status === "PAID") return type === "REVENUE" ? "paidRevenue" : "paidExpenses";
  if (type === "REVENUE") return OPEN_STATUSES.has(status) ? "openReceivables" : null;
  return status === "PENDING" ? "pendingPayables" : null;
};
const empty = () => Object.fromEntries(FIGURES.map((figure) => [figure, 0]));

// Totals per currency are exact. The GHS total converts CAD at today's rate, not
// the rate on the payment date, so callers must label it as converted.
export const summarizeAccountingRows = (rows, cadToGhsRate) => {
  const currencies = new Map();
  const ghs = empty();
  const counts = empty();
  for (const row of rows) {
    const figure = figureFor(row);
    const amount = Number(row.amount);
    if (!figure || !Number.isFinite(amount)) continue;
    if (!currencies.has(row.currency)) currencies.set(row.currency, empty());
    const totals = currencies.get(row.currency);
    totals[figure] = roundDisplayAmount(totals[figure] + amount);
    ghs[figure] = roundDisplayAmount(ghs[figure] + convertAmountToGhs(amount, row.currency, { cadToGhsRate }));
    counts[figure] += 1;
  }
  return {
    currencies: [...currencies].map(([currency, totals]) => ({ currency, ...totals })).sort((a, b) => a.currency.localeCompare(b.currency)),
    ghs,
    counts,
    conversion: { from: "CAD", to: "GHS", rate: cadToGhsRate, applied: currencies.has("CAD") },
  };
};

const ALL_TIME = new Date(0);
// Money received or spent belongs to a period. Money still owed does not: a
// balance due last month is still owed, so open figures ignore the period.
export const selectSummaryRows = (rows, { start, end }) => rows.filter((row) => {
  if (row.status !== "PAID" || start.getTime() === 0) return true;
  // Opening balances have no proven payment date, so only "all time" counts them.
  if (row.isOpeningBalance) return false;
  const paidAt = new Date(row.paidAt || row.createdAt);
  return paidAt >= start && paidAt <= end;
});

export const createFinancialSummary = ({ loadAccountingRows, refreshRate, getRate, now = () => new Date() }) => async (scope, { start, end }) => {
  const [{ entries, faakoStatus }] = await Promise.all([loadAccountingRows({ ...scope, start: ALL_TIME, end }), refreshRate()]);
  return {
    ...summarizeAccountingRows(selectSummaryRows(entries, { start, end }), getRate()),
    faakoStatus,
    window: { start: start.toISOString(), end: end.toISOString() },
    generatedAt: now().toISOString(),
  };
};
