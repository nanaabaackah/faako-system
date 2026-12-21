import AlertSettings from "../Settings/AlertSettings";
import { useInitialPageLoading } from "../../hooks/useInitialPageLoading";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, ERPPrimaryAction, ERPSecondaryAction, SelectField } from "@faako/ui";
import { apiGet, apiPatch, apiPost } from "../../api/client";
import { formatDateTime } from "../../utils/formatters";
import { useTransientToast } from "../../hooks/useTransientToast";
import "./Reports.css";

const EMPTY_TEMPLATE = {
  enabled: true,
  scheduleFrequency: "weekly",
  subjectPrefix: "",
  heading: "",
  introText: "",
  footerText: "",
  contentOptions: {},
  weekdayUtc: 1,
  monthDayUtc: 1,
  hourUtc: 9,
  minuteUtc: 0,
  daysBeforeDue: 2,
};

const WEEKDAY_OPTIONS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

const formatReportDate = (value, fallback) => {
  if (!value) return fallback;
  return formatDateTime(value);
};

const buildSendResultMessage = (report, result) => {
  if (!result) return `${report.title} finished.`;
  if (result.skipped) return result.reason || `${report.title} was skipped.`;
  if (result.ok === false) return result.error || `${report.title} failed.`;

  if (report.key === "weekly_kpi") {
    return `${report.title} sent to ${result.recipientCount ?? 0} recipient${
      result.recipientCount === 1 ? "" : "s"
    }.`;
  }
  if (report.key === "rent_monthly_summary") {
    const summaryLabel =
      result.sentCount === 1 ? "1 tenant summary" : `${result.sentCount ?? 0} tenant summaries`;
    return `${report.title} sent ${summaryLabel} to ${result.recipientCount ?? 0} recipient${
      result.recipientCount === 1 ? "" : "s"
    }.`;
  }
  if (report.key === "accounting_scheduled_reminder") {
    return `${report.title} sent ${result.sentCount ?? 0} reminder email${
      result.sentCount === 1 ? "" : "s"
    } covering ${result.entryCount ?? 0} entr${result.entryCount === 1 ? "y" : "ies"}.`;
  }
  return `${report.title} sent.`;
};

const buildDraftFromReport = (report) => ({
  enabled: report?.enabled !== false,
  scheduleFrequency: report?.schedule?.frequency || report?.scheduleType || "weekly",
  subjectPrefix: report?.template?.subjectPrefix || "",
  heading: report?.template?.heading || "",
  introText: report?.template?.introText || "",
  footerText: report?.template?.footerText || "",
  contentOptions: report?.contentOptions || {},
  weekdayUtc: report?.schedule?.weekdayUtc ?? 1,
  monthDayUtc: report?.schedule?.monthDayUtc ?? 1,
  hourUtc: report?.schedule?.hourUtc ?? 9,
  minuteUtc: report?.schedule?.minuteUtc ?? 0,
  daysBeforeDue: report?.schedule?.daysBeforeDue ?? 2,
});

const Reports = () => {
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const initialPageLoading = useInitialPageLoading(reportsLoading);
  const [reportsError, setReportsError] = useState("");
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({
    id: "reports-action",
    feedback: status,
    setFeedback: setStatus,
    consumeTones: ["success", "error", "warning"],
  });
  const [editingKey, setEditingKey] = useState("");
  const [draft, setDraft] = useState(EMPTY_TEMPLATE);
  const [sendingKey, setSendingKey] = useState("");
  const [savingKey, setSavingKey] = useState("");
  const [togglingKey, setTogglingKey] = useState("");
  const enabledReports = reports.filter((report) => report.enabled);
  const latestReportActivity = useMemo(() => {
    const timestamps = reports
      .map((report) => report.lastRunAt)
      .filter(Boolean)
      .sort((left, right) => new Date(right) - new Date(left));
    return timestamps[0] || null;
  }, [reports]);

  const loadReports = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setReportsLoading(true);
    }

    try {
      const payload = await apiGet("/api/reports", {
        fallbackMessage: "Unable to load reports.",
      });

      setReports(Array.isArray(payload?.reports) ? payload.reports : []);
      setReportsError("");
    } catch (loadError) {
      setReportsError(loadError.message || "Unable to load reports.");
    } finally {
      if (!silent) {
        setReportsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleRefresh = async () => {
    if (reportsLoading || isRefreshing) return;
    setIsRefreshing(true);
    try { await loadReports({ silent: true }); }
    finally { setIsRefreshing(false); }
  };

  const handleEditToggle = (report) => {
    if (editingKey === report.key) {
      setEditingKey("");
      setDraft(EMPTY_TEMPLATE);
      return;
    }
    setEditingKey(report.key);
    setDraft(buildDraftFromReport(report));
  };

  const handleDraftChange = (field, value) => {
    setDraft((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const handleContentOptionChange = (optionKey, checked) => {
    setDraft((current) => ({
      ...current,
      contentOptions: {
        ...(current.contentOptions || {}),
        [optionKey]: checked,
      },
    }));
  };

  const handleSaveReport = async (report) => {
    if (savingKey) return;
    setSavingKey(report.key);
    setStatus({ tone: "", message: "" });

    try {
      const payload = await apiPatch(`/api/reports/${report.key}`, draft, {
        fallbackMessage: "Unable to update report.",
      });

      setReports((current) =>
        current.map((item) => (item.key === report.key ? payload.report || item : item))
      );
      setStatus({ tone: "success", message: `${report.title} updated.` });
      setEditingKey("");
      setDraft(EMPTY_TEMPLATE);
    } catch (saveError) {
      setStatus({ tone: "error", message: saveError.message || "Unable to update report." });
    } finally {
      setSavingKey("");
    }
  };

  const handleToggleEnabled = async (report) => {
    const nextEnabled = !report.enabled;
    setTogglingKey(report.key);
    setStatus({ tone: "", message: "" });

    try {
      const payload = await apiPatch(
        `/api/reports/${report.key}`,
        {
          ...buildDraftFromReport(report),
          enabled: nextEnabled,
        },
        {
          fallbackMessage: "Unable to update report.",
        }
      );

      const updatedReport = payload.report || report;
      setReports((current) =>
        current.map((item) => (item.key === report.key ? updatedReport : item))
      );

      if (editingKey === report.key) {
        setDraft(buildDraftFromReport(updatedReport));
      }

      setStatus({
        tone: "success",
        message: `${report.title} ${nextEnabled ? "enabled" : "disabled"}.`,
      });
    } catch (toggleError) {
      setStatus({
        tone: "error",
        message: toggleError.message || "Unable to update report.",
      });
    } finally {
      setTogglingKey("");
    }
  };

  const handleSendNow = async (report) => {
    if (sendingKey) return;
    setSendingKey(report.key);
    setStatus({ tone: "", message: "" });

    try {
      const payload = await apiPost(`/api/reports/${report.key}/send`, undefined, {
        fallbackMessage: "Unable to send report.",
      });

      if (payload?.report) {
        setReports((current) =>
          current.map((item) => (item.key === report.key ? payload.report : item))
        );
      } else {
        loadReports({ silent: true });
      }

      setStatus({
        tone: payload?.result?.ok === false ? "error" : "success",
        message: buildSendResultMessage(report, payload?.result),
      });
    } catch (sendError) {
      setStatus({ tone: "error", message: sendError.message || "Unable to send report." });
    } finally {
      setSendingKey("");
    }
  };

  if (initialPageLoading) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading reports" message="" className="dev-erp-page-skeleton" />;

  return (
    <section className="page reports-page">
      <header className="page-header">
        <div>
          
          <h1>Notifications</h1>
          
        </div>
        <div className="header-actions">
          <ERPSecondaryAction className="button button-ghost" onClick={handleRefresh} disabled={reportsLoading} loading={isRefreshing} loadingLabel="Refreshing">Refresh</ERPSecondaryAction>
        </div>
      </header>

      {reportsLoading ? (
        <AnimatedLoadingState compact className="panel" title="Loading report data" />
      ) : null}

      {reportsError ? (
        <div className="notice is-error" role="alert">
          {reportsError}
        </div>
      ) : null}

      <div id="reports-overview" className="panel-grid">
        <article className="panel metric-card">
          <span className="kpi-label">Automated reports</span>
          <div className="kpi-value">{reports.length}</div>
          <span className="kpi-delta">{enabledReports.length} enabled</span>
        </article>
        <article className="panel metric-card">
          <span className="kpi-label">Last email activity</span>
          <div className="kpi-value reports-kpi-value">
            {latestReportActivity ? formatDateTime(latestReportActivity) : "No sends yet"}
          </div>
          <span className="kpi-delta">Across all scheduled reports</span>
        </article>
        <article className="panel metric-card">
          <span className="kpi-label">Delivery workflow</span>
          <div className="kpi-value reports-kpi-value">Scheduled email</div>
          <span className="kpi-delta">Open a report to review its schedule and recipients</span>
        </article>
      </div>

      <h2>Scheduled emails</h2>
      <div id="reports-list" className="reports-grid">
        {reports.map((report) => {
          const isEditing = editingKey === report.key;
          const isSending = sendingKey === report.key;
          const isSaving = savingKey === report.key;
          const isToggling = togglingKey === report.key;
          const activeScheduleType = draft.scheduleFrequency || report.scheduleType;
          const handleCardOpen = () => {
            if (!isEditing) {
              handleEditToggle(report);
            }
          };

          return (
            <article
              className={`panel report-card ${isEditing ? "is-editing" : "is-collapsed"}`.trim()}
              key={report.key}
              role={isEditing ? undefined : "button"}
              tabIndex={isEditing ? undefined : 0}
              onClick={isEditing ? undefined : handleCardOpen}
              onKeyDown={
                isEditing
                  ? undefined
                  : (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleCardOpen();
                      }
                    }
              }
              aria-expanded={isEditing}
            >
              <div className="panel-header">
                <div>
                  <h3>{report.title}</h3>
                  <p className="muted">{report.description}</p>
                </div>
                <span className={`status-pill is-${report.enabled ? "success" : "warning"}`}>
                  {report.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>

              <div className="report-card__meta">
                <div className="report-card__meta-item">
                  <span>Schedule</span>
                  <strong>{report.scheduleLabel}</strong>
                </div>
                <div className="report-card__meta-item">
                  <span>Delivery</span>
                  <strong>{report.deliveryLabel}</strong>
                </div>
                <div className="report-card__meta-item">
                  <span>Recipients</span>
                  <strong>{report.recipientLabel}</strong>
                </div>
                <div className="report-card__meta-item">
                  <span>From email</span>
                  <strong>{report.sender}</strong>
                </div>
              </div>

              <div className="report-card__runtime">
                <div className="list-row is-split">
                  <span className="table-strong">Last run</span>
                  <span>{formatReportDate(report.lastRunAt, "Not sent yet")}</span>
                </div>
                <div className="list-row is-split">
                  <span className="table-strong">Next scheduled run</span>
                  <span>{formatReportDate(report.lastScheduledFor, "Not scheduled")}</span>
                </div>
                <div className="list-row">
                  <span className="table-strong">Latest result</span>
                  <span className="muted">{report.lastResultLabel}</span>
                </div>
              </div>

              <div className="report-card__actions">
                <button
                  className={`button button-ghost report-card__toggle ${
                    report.enabled ? "" : "is-disabled"
                  }`.trim()}
                  type="button"
                  aria-pressed={report.enabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleToggleEnabled(report);
                  }}
                  disabled={isToggling}
                >
                  {isToggling
                    ? report.enabled
                      ? "Disabling..."
                      : "Enabling..."
                    : report.enabled
                      ? "Disable report"
                      : "Enable report"}
                </button>
                <ERPPrimaryAction className="button button-primary" onClick={(event) => {
                    event.stopPropagation();
                    handleSendNow(report);
                  }} disabled={Boolean(sendingKey)} loading={isSending} loadingLabel="Sending">Send now</ERPPrimaryAction>
              </div>

              {isEditing ? (
                <div className="report-editor">
                  <div className="report-editor__schedule">
                    <div className="panel-header">
                      <div>
                        <h4>Schedule</h4>
                        
                      </div>
                    </div>

                    <div className="report-editor__grid">
                      <SelectField
                          fieldClassName="form-field"
                          label="Frequency"
                          value={draft.scheduleFrequency}
                          onChange={(event) =>
                            handleDraftChange("scheduleFrequency", event.target.value)
                          }
                          disabled={!Array.isArray(report.scheduleOptions) || report.scheduleOptions.length <= 1}
                        >
                          {(Array.isArray(report.scheduleOptions) && report.scheduleOptions.length
                            ? report.scheduleOptions
                            : [{ value: report.scheduleType, label: report.scheduleType }]).map(
                            (option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            )
                          )}
                      </SelectField>

                      {activeScheduleType === "weekly" ? (
                        <SelectField
                            fieldClassName="form-field"
                            label="Scheduled day"
                            value={draft.weekdayUtc}
                            onChange={(event) =>
                              handleDraftChange("weekdayUtc", Number(event.target.value))
                            }
                          >
                            {WEEKDAY_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                        </SelectField>
                      ) : null}

                      {activeScheduleType === "monthly" ? (
                        <label className="form-field">
                          <span>Scheduled day of month</span>
                          <input
                            className="input"
                            type="number"
                            min="1"
                            max="28"
                            value={draft.monthDayUtc}
                            onChange={(event) =>
                              handleDraftChange("monthDayUtc", Number(event.target.value))
                            }
                          />
                        </label>
                      ) : null}

                      {activeScheduleType === "reminder" ? (
                        <label className="form-field">
                          <span>Days before due date</span>
                          <input
                            className="input"
                            type="number"
                            min="1"
                            max="30"
                            value={draft.daysBeforeDue}
                            onChange={(event) =>
                              handleDraftChange("daysBeforeDue", Number(event.target.value))
                            }
                          />
                        </label>
                      ) : null}

                      <label className="form-field">
                        <span>Hour (UTC)</span>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          max="23"
                          value={draft.hourUtc}
                          onChange={(event) =>
                            handleDraftChange("hourUtc", Number(event.target.value))
                          }
                        />
                      </label>

                      <label className="form-field">
                        <span>Minute (UTC)</span>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          max="59"
                          value={draft.minuteUtc}
                          onChange={(event) =>
                            handleDraftChange("minuteUtc", Number(event.target.value))
                          }
                        />
                      </label>
                    </div>
                  </div>

                  {Array.isArray(report.contentOptionDefinitions) &&
                  report.contentOptionDefinitions.length ? (
                    <div className="report-editor__content">
                      <div className="panel-header">
                        <div>
                          <h4>Included in email</h4>
                          
                        </div>
                      </div>

                      <div className="report-checkbox-grid">
                        {report.contentOptionDefinitions.map((option) => (
                          <label className="report-checkbox" key={option.key}>
                            <input
                              type="checkbox"
                              checked={draft.contentOptions?.[option.key] !== false}
                              onChange={(event) =>
                                handleContentOptionChange(option.key, event.target.checked)
                              }
                            />
                            <span>{option.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="report-editor__grid">
                    <label className="form-field">
                      <span>Subject prefix</span>
                      <input
                        className="input"
                        type="text"
                        value={draft.subjectPrefix}
                        onChange={(event) => handleDraftChange("subjectPrefix", event.target.value)}
                        placeholder="Weekly KPI rollup"
                      />
                    </label>
                    <label className="form-field">
                      <span>Email heading</span>
                      <input
                        className="input"
                        type="text"
                        value={draft.heading}
                        onChange={(event) => handleDraftChange("heading", event.target.value)}
                        placeholder="Dev KPI weekly report"
                      />
                    </label>
                  </div>

                  <label className="form-field">
                    <span>Intro message</span>
                    <textarea
                      className="input"
                      rows="4"
                      value={draft.introText}
                      onChange={(event) => handleDraftChange("introText", event.target.value)}
                      placeholder="Optional lead-in shown above the report details."
                    />
                  </label>

                  <label className="form-field">
                    <span>Footer message</span>
                    <textarea
                      className="input"
                      rows="4"
                      value={draft.footerText}
                      onChange={(event) => handleDraftChange("footerText", event.target.value)}
                      placeholder="Optional closing note shown at the end of the report email."
                    />
                  </label>

                  <div className="report-editor__actions">
                    <button
                      className="button button-ghost"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditingKey("");
                        setDraft(EMPTY_TEMPLATE);
                      }}
                    >
                      Cancel
                    </button>
                    <ERPPrimaryAction className="button button-primary" onClick={() => handleSaveReport(report)} disabled={Boolean(savingKey)} loading={isSaving} loadingLabel="Saving">Save changes</ERPPrimaryAction>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <h2>Service alerts</h2>
      <AlertSettings />
    </section>
  );
};

export default Reports;
