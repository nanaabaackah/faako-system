import { useEffect, useState } from "react";
import { DateField, InlineNotice } from "@faako/ui";
import { WATER_REPORTS } from "@faako/water-domain/waterReports";
import { toWaterBusinessDay } from "@faako/water-domain/waterSettings";
import PortalAction from "../../../components/PortalAction.jsx";
import TablePagination from "../../../components/TablePagination.jsx";
import { useTableView } from "../../../components/TableControls.jsx";
import { DocumentDownload } from "iconsax-react";
import { reebsApiResponse } from "../../../api/client.js";

// Calendar periods in Ghana time; "custom" uses the From and To fields.
export const REPORT_PERIODS = [
  { value: "month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "30", label: "Last 30 days" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom" },
];

const shiftDay = (day, days) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const resolveReportPeriod = (preset, custom = {}, now = new Date()) => {
  const today = toWaterBusinessDay(now.toISOString());
  const [year, month] = today.split("-");
  if (preset === "month") return { from: `${year}-${month}-01`, to: today };
  if (preset === "last-month") {
    const firstOfThisMonth = `${year}-${month}-01`;
    const lastOfPrevious = shiftDay(firstOfThisMonth, -1);
    return { from: `${lastOfPrevious.slice(0, 7)}-01`, to: lastOfPrevious };
  }
  if (preset === "30") return { from: shiftDay(today, -29), to: today };
  if (preset === "year") return { from: `${year}-01-01`, to: today };
  if (preset === "custom") return { from: custom.from || null, to: custom.to || null };
  return { from: null, to: null };
};

// Report rows arrive in the order the API chose; the table only pages them.
const NO_SORTING = {};

const reportUrl = (key, period, extra = {}) => {
  const params = new URLSearchParams({ report: key });
  if (period.from) params.set("from", period.from);
  if (period.to) params.set("to", period.to);
  for (const [name, value] of Object.entries(extra)) params.set(name, value);
  return `/api/water?${params}`;
};

function ReportTable({ report, formatCurrency, formatDate }) {
  const table = useTableView(report.rows, NO_SORTING, { resetKey: `${report.key}:${report.period.from}:${report.period.to}` });
  const cell = (column, value) => {
    if (value === null || value === undefined || value === "") return column.type === "money" ? formatCurrency(0) : "—";
    if (column.type === "money") return formatCurrency(value);
    if (column.type === "date") return formatDate(value);
    return String(value);
  };
  if (!report.rows.length) return <p className="water-module-empty">Nothing to report for this period.</p>;
  return (
    <div className="water-module-table-wrap" role="region" aria-label={`${report.title} table`} tabIndex={0}>
      <TablePagination {...table.pagination} header />
      <table className="water-module-table water-payments-table water-report-table">
        <thead><tr>{report.columns.map((column) => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, index) => (
          <tr key={`${index}-${row[report.columns[0].key]}`}>
            {report.columns.map((column) => (
              <td key={column.key} data-label={column.label} className={column.type === "money" || column.type === "count" ? "water-report-number" : undefined}>
                {cell(column, row[column.key])}
              </td>
            ))}
          </tr>
        ))}</tbody>
        {report.totals ? <tfoot className="admin-table-footer"><tr>
          {report.columns.map((column, index) => {
            const value = report.totals[column.key];
            if (value === undefined || value === null || column.perProduct) {
              return <td key={column.key} className="admin-table-summary-cell is-empty" />;
            }
            return <td key={column.key} className={`admin-table-summary-cell${index === 0 ? " is-count" : ""}`}
              data-label={index === 0 ? "Total" : column.label}>
              <span className="admin-table-summary-value">{index === 0 || column.type === "text" ? String(value) : cell(column, value)}</span>
            </td>;
          })}
        </tr></tfoot> : null}
      </table>
      <TablePagination {...table.pagination} />
    </div>
  );
}

// Reports (owner and admin). Each report is built by the API from the same
// rows and definitions as the dashboard; the CSV export is audited there.
export default function WaterReports({ reportKey, onReportChange, formatCurrency, formatDate }) {
  const current = WATER_REPORTS.find((report) => report.value === reportKey) || WATER_REPORTS[0];
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState(() => resolveReportPeriod("month"));
  const [includePhone, setIncludePhone] = useState(false);
  const [state, setState] = useState({ loading: true, error: "", report: null });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const period = current.period ? resolveReportPeriod(preset, custom) : { from: null, to: null };
  const periodInvalid = Boolean(period.from && period.to && period.from > period.to);
  const requestUrl = reportUrl(current.value, period);

  useEffect(() => {
    if (periodInvalid) return undefined;
    let active = true;
    setState((previous) => ({ ...previous, loading: true, error: "" }));
    reebsApiResponse(requestUrl).then(async (response) => {
      const data = await response.json().catch(() => null);
      if (!active) return;
      if (!response.ok || !data?.report) {
        setState({ loading: false, error: data?.error || "This report could not load. Refresh to try again.", report: null });
      } else {
        setState({ loading: false, error: "", report: data.report });
      }
    }).catch(() => {
      if (active) setState({ loading: false, error: "This report could not load. Check the connection and refresh.", report: null });
    });
    return () => { active = false; };
  }, [requestUrl, periodInvalid]);

  const exportCsv = async () => {
    setExporting(true);
    setExportError("");
    try {
      const response = await reebsApiResponse(reportUrl(current.value, period, {
        format: "csv", ...(current.phones && includePhone ? { includePhone: "1" } : {}),
      }));
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.csv !== "string") throw new Error(data?.error || "The export could not be created.");
      const url = URL.createObjectURL(new Blob([data.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = data.filename || `reebs-water-${current.value}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(error.message || "The export could not be created.");
    } finally {
      setExporting(false);
    }
  };

  const report = state.report?.key === current.value ? state.report : null;
  return (
    <section className="water-module-ledgers">
      <article id="water-reports" tabIndex={-1} aria-label="Water reports" className="admin-card water-module-table-card">
        <div className="water-module-card-head">
          <div>
            <h2 className="water-module-card-title">{current.label}</h2>
            <p className="water-settings-hint">{current.period
              ? `By ${current.period.toLowerCase()}, Ghana time.`
              : `As of ${formatDate(report?.period?.asOf || toWaterBusinessDay(new Date().toISOString()))}.`}</p>
          </div>
        </div>
        <div className="water-module-status-filters" aria-label="Reports">
          {WATER_REPORTS.map((option) => (
            <button key={option.value} type="button" aria-pressed={current.value === option.value}
              className={`water-module-status-filter ${current.value === option.value ? "is-active" : ""}`}
              onClick={() => onReportChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>

        <div className="water-module-form water-report-controls">
          {current.period ? <>
            <div className="water-module-status-filters" aria-label="Report period">
              {REPORT_PERIODS.map((option) => (
                <button key={option.value} type="button" aria-pressed={preset === option.value}
                  className={`water-module-status-filter ${preset === option.value ? "is-active" : ""}`}
                  onClick={() => {
                    if (option.value === "custom") setCustom(resolveReportPeriod(preset, custom));
                    setPreset(option.value);
                  }}>
                  {option.label}
                </button>
              ))}
            </div>
            {preset === "custom" ? <div className="water-report-dates">
              <label>From<DateField value={custom.from || ""} ariaLabel="Report from"
                onChangeValue={(value) => setCustom((previous) => ({ ...previous, from: value }))} /></label>
              <label>To<DateField value={custom.to || ""} ariaLabel="Report to"
                onChangeValue={(value) => setCustom((previous) => ({ ...previous, to: value }))} /></label>
            </div> : null}
          </> : null}
          <div className="water-report-export">
            {current.phones ? <label className="water-credit-checkbox">
              <input type="checkbox" checked={includePhone} onChange={(event) => setIncludePhone(event.target.checked)} />
              Include phone numbers in the export
            </label> : null}
            <PortalAction className="water-report-export-action" icon={DocumentDownload}
              label={exporting ? "Exporting…" : "Export CSV"} onClick={exportCsv}
              disabled={exporting || state.loading || periodInvalid || !report} />
          </div>
        </div>

        {periodInvalid ? <InlineNotice tone="warning" compact title="Check the dates" message="The start date is after the end date." />
          : state.error ? <InlineNotice tone="error" compact title="Report unavailable" message={state.error} />
            : state.loading || !report ? <p className="water-module-empty water-module-loading-copy" role="status" aria-live="polite">Loading report…</p>
              : <ReportTable report={report} formatCurrency={formatCurrency} formatDate={formatDate} />}
        {exportError ? <InlineNotice tone="error" compact title="Export failed" message={exportError} /> : null}
        {report?.notes?.map((note) => <p key={note} className="admin-modal-meta">{note}</p>)}
      </article>
    </section>
  );
}
