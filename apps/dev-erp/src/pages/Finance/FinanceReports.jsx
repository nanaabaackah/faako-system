import { useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction, ErpPanel, ErpPanelHeader, SelectField } from "@faako/ui";
import { apiGet } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import { readStoredSessionUser } from "../../utils/authSession";
import downloadCsv from "../../utils/exportCsv";
import { FINANCE_RANGES, getRangeLabel } from "./financeRanges";

const ROWS = [
  { label: "Received", read: (totals) => totals.paidRevenue },
  { label: "Spent", read: (totals) => totals.paidExpenses },
  { label: "Net", read: (totals) => totals.paidRevenue - totals.paidExpenses },
  { label: "Still owed to you", read: (totals) => totals.openReceivables },
  { label: "Still to pay", read: (totals) => totals.pendingPayables },
];
const money = (amount) => Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (value) => (value ? String(value).slice(0, 10) : "");

export default function FinanceReports() {
  const user = useMemo(() => readStoredSessionUser(), []);
  const isAdmin = user?.role?.name === "Admin";
  const [range, setRange] = useState("mtd");
  const [organizationId, setOrganizationId] = useState(isAdmin ? "all" : "");
  const [organizations, setOrganizations] = useState([]);
  const [result, setResult] = useState({ key: "", summary: null, error: "" });
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "finance-reports", feedback, setFeedback, consumeTones: ["success", "error"] });

  const query = new URLSearchParams({ range, ...(organizationId ? { organizationId } : {}) }).toString();
  useEffect(() => {
    let active = true;
    apiGet(`/api/accounting/summary?${query}`, { fallbackMessage: "Unable to load this report" })
      .then((summary) => { if (active) setResult({ key: query, summary, error: "" }); })
      .catch((error) => { if (active) setResult({ key: query, summary: null, error: error.message }); });
    return () => { active = false; };
  }, [query]);
  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    // The report still works without the list, so a failure only hides the choice.
    apiGet("/api/organizations").then((payload) => { if (active) setOrganizations(Array.isArray(payload) ? payload : []); }).catch(() => {});
    return () => { active = false; };
  }, [isAdmin]);

  const exportTransactions = async () => {
    setExporting(true);
    try {
      const { entries = [] } = await apiGet(`/api/accounting/entries?${query}`, { fallbackMessage: "Unable to export transactions" });
      if (!entries.length) {
        setFeedback({ tone: "error", message: "There are no transactions in this period." });
        return;
      }
      downloadCsv(`transactions_${range}_${new Date().toISOString().slice(0, 10)}.csv`, [
        ["Organisation", "Type", "Status", "Description", "Currency", "Amount", "Invoice", "Due", "Paid"],
        ...entries.map((entry) => [entry.organization?.name, entry.type, entry.status, entry.serviceName, entry.currency, entry.amount, entry.invoiceNumber, day(entry.dueAt), day(entry.paidAt)]),
      ]);
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setExporting(false);
    }
  };

  const loading = result.key !== query;
  const { summary, error } = result;
  const columns = summary ? [...summary.currencies, ...(summary.conversion.applied ? [{ currency: "Total in GHS", ...summary.ghs }] : [])] : [];
  return (
    <section className="page">
      <header className="page-header">
        <div><h1>Reports</h1></div>
        <div className="header-actions">
          <SelectField ariaLabel="Period" value={range} onChange={(event) => setRange(event.target.value)}>
            {FINANCE_RANGES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </SelectField>
          {organizations.length > 1 ? (
            <SelectField ariaLabel="Organization" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
              <option value="all">All organizations</option>
              {organizations.map((organization) => <option key={organization.id} value={String(organization.id)}>{organization.name}</option>)}
            </SelectField>
          ) : null}
          <ERPSecondaryAction onClick={() => void exportTransactions()} loading={exporting} loadingLabel="Exporting...">Export transactions</ERPSecondaryAction>
        </div>
      </header>
      {loading ? <AnimatedLoadingState compact className="panel" title="Loading report" message="" /> : null}
      {!loading && error ? <ERPNotice tone="error" title="Report unavailable" message={error} /> : null}
      {!loading && summary ? (
        <ErpPanel>
          <ErpPanelHeader title={getRangeLabel(range)} />
          {columns.length ? (
            <div className="finance-report">
              <table>
                <thead><tr><th scope="col"><span className="sr-only">Figure</span></th>{columns.map(({ currency }) => <th key={currency} scope="col">{currency}</th>)}</tr></thead>
                <tbody>
                  {ROWS.map(({ label, read }) => (
                    <tr key={label}><th scope="row">{label}</th>{columns.map((totals) => <td key={totals.currency}>{money(read(totals))}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="muted">No transactions in this period.</p>}
          <p className="muted">
            Amounts still owed or still to pay are today&apos;s balances, whatever the period.
            {summary.conversion.applied ? ` CAD is converted to GHS at today's rate (${summary.conversion.rate.toFixed(2)}).` : ""}
          </p>
        </ErpPanel>
      ) : null}
    </section>
  );
}
