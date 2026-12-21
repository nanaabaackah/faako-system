import { useInitialPageLoading } from "../../hooks/useInitialPageLoading";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  SYNC_STATES,
  SyncReviewPanel,
  createIndexedDbQueueStorage,
  getQueueActionLabel,
  getQueueItemLastError,
  markQueuedActionResolved,
  useQueuedActionCancel,
  useQueuedActionRetry,
  useSyncQueueSummary,
} from "@faako/offline-sync";
import {
  Checkbox,
  ERPActionBar,
  ERPActivityFeed,
  AnimatedLoadingState,
  ERPFieldGroup,
  ERPNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  ErpPanel,
  ErpPanelGrid,
  ErpPanelHeader,
  SecurityActionButton,
  SecurityState,
  StackGroup,
} from "@faako/ui";
import { apiGet, apiPost, ApiError } from "../../api/client";
import { readStoredSessionUser } from "../../utils/authSession";
import { formatDateTime } from "../../utils/formatters";
import { useTransientToast } from "../../hooks/useTransientToast";

/* global __DEV_ERP_VERSION__, __DEV_ERP_COMMIT__ */

const DEFAULT_PREFS = {
  email: false,
  slack: false,
  sms: false,
  notifyOffline: true,
  notifyDegraded: true,
  emailRecipients: "",
  slackChannel: "",
  smsRecipients: "",
};

const Settings = () => {
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({
    id: "settings-action",
    feedback: status,
    setFeedback: setStatus,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoadingPrefs, setIsLoadingPrefs] = useState(true);
  const initialPageLoading = useInitialPageLoading(isLoadingPrefs);
  const [hasSession, setHasSession] = useState(true);
  const [canManagePlatform, setCanManagePlatform] = useState(true);
  const [isSmsAvailable, setIsSmsAvailable] = useState(false);
  const [storageMode, setStorageMode] = useState("memory");
  const [lastEmailSentAt, setLastEmailSentAt] = useState(null);
  const [retention, setRetention] = useState(null);
  const [retentionPreview, setRetentionPreview] = useState(null);
  const [isPreviewingRetention, setIsPreviewingRetention] = useState(false);
  const [retentionError, setRetentionError] = useState("");
  const storedUser = useMemo(() => readStoredSessionUser(), []);
  const currentActorId = storedUser?.id || storedUser?.userId || "";
  const currentOrganizationId = storedUser?.organizationId || "";
  const syncReviewStorage = useMemo(() => createIndexedDbQueueStorage(), []);
  const syncReview = useSyncQueueSummary({
    storage: syncReviewStorage,
    sourceApp: "dev-erp",
    organizationId: currentOrganizationId,
    actorId: currentActorId,
    enabled: Boolean(currentOrganizationId && currentActorId),
  });
  const refreshSyncReview = syncReview.refresh;
  const [syncResolvingId, setSyncResolvingId] = useState("");
  const {
    retry: retryQueuedAction,
    retryingId: retryingQueuedActionId,
    error: retryQueuedActionError,
  } = useQueuedActionRetry({
    storage: syncReviewStorage,
    onAfterChange: refreshSyncReview,
  });
  const {
    cancel: cancelQueuedAction,
    cancellingId: cancellingQueuedActionId,
    error: cancelQueuedActionError,
  } = useQueuedActionCancel({
    storage: syncReviewStorage,
    onAfterChange: refreshSyncReview,
  });
  const resolveQueuedAction = useCallback(async (item) => {
    if (!item?.id) return;
    setSyncResolvingId(item.id);
    try {
      await markQueuedActionResolved(syncReviewStorage, item, {
        resolution: "Marked resolved from Dev ERP offline sync review.",
      });
      await refreshSyncReview();
    } finally {
      setSyncResolvingId("");
    }
  }, [refreshSyncReview, syncReviewStorage]);

  const syncActivityItems = useMemo(() => {
    const all = [...(syncReview.items || [])];
    all.sort((a, b) =>
      new Date(b.updatedAt || b.createdAt || 0).getTime() -
      new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    return all.slice(0, 5).map((item) => {
      const status = item.status || "";
      const tone =
        status === SYNC_STATES.SYNCED ? "success" :
        status === SYNC_STATES.FAILED || status === SYNC_STATES.NEEDS_REVIEW ? "error" :
        status === SYNC_STATES.CONFLICT ? "warning" :
        status === SYNC_STATES.CANCELLED || status === SYNC_STATES.RESOLVED ? "neutral" :
        "info";
      const lastErr = getQueueItemLastError(item) || "";
      return {
        id: item.id,
        actionLabel: getQueueActionLabel(item),
        statusLabel: status ? status.replace(/_/g, " ") : "",
        tone,
        detail: lastErr ? lastErr.slice(0, 120) : undefined,
        timestamp: item.updatedAt || item.createdAt,
      };
    });
  }, [syncReview.items]);

  useEffect(() => {
    setHasSession(true);
    const loadPrefs = async () => {
      try {
        const payload = await apiGet("/api/alerts/preferences", {
          fallbackMessage: "Unable to load alert preferences",
        });
        setPrefs((prev) => ({
          ...prev,
          email: Boolean(payload.emailEnabled),
          sms: Boolean(payload.smsEnabled),
          notifyOffline: payload.notifyOffline ?? prev.notifyOffline,
          notifyDegraded: payload.notifyDegraded ?? prev.notifyDegraded,
          emailRecipients: payload.emailRecipients ?? prev.emailRecipients,
          smsRecipients: payload.smsRecipients ?? prev.smsRecipients,
        }));
        setIsSmsAvailable(Boolean(payload.smsAvailable));
        setStorageMode(payload.storageMode === "database" ? "database" : "memory");
        setLastEmailSentAt(payload.lastEmailSentAt ?? null);
        setRetention(payload.retention ?? null);
        setIsLoaded(true);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setHasSession(false);
          setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
        } else if (err instanceof ApiError && err.status === 403) {
          setCanManagePlatform(false);
        } else {
          setStatus({ tone: "error", message: err.message });
        }
      } finally {
        setIsLoadingPrefs(false);
      }
    };
    loadPrefs();
  }, []);

  const togglePref = (key) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updatePref = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setStatus({ tone: "", message: "" });
    try {
      const payload = await apiPost(
        "/api/alerts/preferences",
        {
          emailEnabled: prefs.email,
          smsEnabled: prefs.sms,
          notifyOffline: prefs.notifyOffline,
          notifyDegraded: prefs.notifyDegraded,
          emailRecipients: prefs.emailRecipients,
          smsRecipients: prefs.smsRecipients,
        },
        {
          fallbackMessage: "Unable to save alert preferences",
        }
      );
      setPrefs((prev) => ({
        ...prev,
        email: Boolean(payload.emailEnabled),
        sms: Boolean(payload.smsEnabled),
        notifyOffline: payload.notifyOffline ?? prev.notifyOffline,
        notifyDegraded: payload.notifyDegraded ?? prev.notifyDegraded,
        emailRecipients: payload.emailRecipients ?? prev.emailRecipients,
        smsRecipients: payload.smsRecipients ?? prev.smsRecipients,
      }));
      setIsSmsAvailable(Boolean(payload.smsAvailable));
      setStorageMode(payload.storageMode === "database" ? "database" : "memory");
      setLastEmailSentAt(payload.lastEmailSentAt ?? lastEmailSentAt);
      setStatus({ tone: "success", message: "Alert preferences saved." });
      setIsLoaded(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setHasSession(false);
        setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
      } else {
        setStatus({ tone: "error", message: err.message });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestEmail = async () => {
    setIsTestingEmail(true);
    setStatus({ tone: "", message: "" });
    try {
      const emailRecipients = prefs.emailRecipients.trim();
      const payload = await apiPost("/api/alerts/test-email", emailRecipients ? { emailRecipients } : {}, {
        fallbackMessage: "Unable to send test email",
      });
      setStatus({ tone: "success", message: "Test email sent." });
      setLastEmailSentAt(payload?.sentAt ?? new Date().toISOString());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setHasSession(false);
        setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
      } else {
        setStatus({ tone: "error", message: err.message });
      }
    } finally {
      setIsTestingEmail(false);
    }
  };

  const handleRetentionPreview = async () => {
    if (isPreviewingRetention || !retention || !hasSession) return;
    setIsPreviewingRetention(true);
    setRetentionError("");
    setRetentionPreview(null);
    try {
      const preview = await apiPost("/api/alerts/retention/preview", {}, { fallbackMessage: "Unable to preview retention." });
      setRetentionPreview(preview);
    } catch (err) {
      setRetentionError(err.message);
      if (err instanceof ApiError && err.status === 401) setHasSession(false);
    } finally {
      setIsPreviewingRetention(false);
    }
  };

  if (initialPageLoading) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading settings" message="" className="dev-erp-page-skeleton" />;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          
          <h1>Settings</h1>
          
        </div>
      </header>

      {!hasSession ? (
        <SecurityState
          compact
          stateId="session-expired"
          message="Sign in again to load or change alert settings. No changes were saved."
          actions={
            <SecurityActionButton onClick={() => window.location.assign("/login")}>
              Sign in
            </SecurityActionButton>
          }
        />
      ) : status.message ? (
        <ERPNotice
          compact
          tone={status.tone === "error" ? "error" : status.tone || "info"}
          title={status.tone === "success" ? "Settings updated" : "Settings unavailable"}
          message={status.message}
        />
      ) : null}

      {isLoadingPrefs ? (
        <AnimatedLoadingState compact className="panel" title="Loading settings" />
      ) : null}

      {!isLoadingPrefs ? (
        <>
          {canManagePlatform ? <ErpPanelGrid>
            <ErpPanel>
              <ErpPanelHeader
                title="Alert subscriptions"
                
              />
              <StackGroup>
                <Checkbox
                    checked={prefs.email}
                    onChange={() => togglePref("email")}
                    disabled={isLoadingPrefs || !hasSession}
                    label="Email alerts"
                  />
                <Checkbox
                    checked={prefs.sms}
                    onChange={() => togglePref("sms")}
                    disabled={!isSmsAvailable || isLoadingPrefs || !hasSession}
                    label={isSmsAvailable ? "SMS alerts" : "SMS alerts (unavailable)"}
                  />
                <ERPFieldGroup className="form-field" label="Email recipients">
                  <input
                    className="input"
                    type="text"
                    placeholder="ops@company.com"
                    value={prefs.emailRecipients}
                    onChange={(event) => updatePref("emailRecipients", event.target.value)}
                    disabled={isLoadingPrefs || !hasSession}
                  />
                </ERPFieldGroup>
                <ERPFieldGroup className="form-field" label="SMS recipients">
                  <input
                    className="input"
                    type="text"
                    placeholder="+15550100, +233241234567"
                    value={prefs.smsRecipients}
                    onChange={(event) => updatePref("smsRecipients", event.target.value)}
                    disabled={!isSmsAvailable || isLoadingPrefs || !hasSession}
                  />
                </ERPFieldGroup>
                <ERPActionBar className="header-actions" align="start">
                  <ERPPrimaryAction
                    className="button button-primary"
                    onClick={handleSave}
                    loading={isSaving}
                    disabled={isLoadingPrefs || !hasSession}
                    loadingLabel="Saving..."
                  >
                    Save preferences
                  </ERPPrimaryAction>
                  <ERPSecondaryAction
                    className="button button-ghost"
                    onClick={handleTestEmail}
                    loading={isTestingEmail}
                    loadingLabel="Sending..."
                    disabled={
                      !prefs.email || !isLoaded || isLoadingPrefs || !hasSession
                    }
                  >
                    Send test email
                  </ERPSecondaryAction>
                </ERPActionBar>
                <p className="muted">
                  Last email sent{" "}
                  {lastEmailSentAt ? formatDateTime(lastEmailSentAt) : "not yet available"}.
                </p>
              </StackGroup>
            </ErpPanel>

            <ErpPanel>
              <ErpPanelHeader
                title="Alert triggers"
                
              />
              <StackGroup>
                <Checkbox
                    checked={prefs.notifyOffline}
                    onChange={() => togglePref("notifyOffline")}
                    disabled={isLoadingPrefs || !hasSession}
                    label="Notify when a service is offline"
                  />
                <Checkbox
                    checked={prefs.notifyDegraded}
                    onChange={() => togglePref("notifyDegraded")}
                    disabled={isLoadingPrefs || !hasSession}
                    label="Notify when a service is degraded"
                  />
                {storageMode !== "database" ? <ERPNotice tone="warning" message="Alert settings may be lost after a restart." compact /> : null}
              </StackGroup>
            </ErpPanel>
          </ErpPanelGrid> : (
            <ERPNotice compact tone="info" title="Service alerts" message="Service alerts cover every organisation, so only the platform administrator can change them." />
          )}

          {retention && hasSession ? (
            <ErpPanel>
              <ErpPanelHeader title="Data retention" />
              <StackGroup>
                <dl className="retention-summary">
                  <div><dt>Raw monitoring history</dt><dd>{retention.retentionDays} days</dd></div>
                  <div><dt>Hourly summaries</dt><dd>{retention.hourlyRetentionDays} days</dd></div>
                  <div><dt>Daily summaries</dt><dd>{retention.dailyRetentionDays} days</dd></div>
                  <div><dt>Daily preview</dt><dd>{retention.previewScheduled ? "2 am GMT" : "Off"}</dd></div>
                  <div><dt>Automatic archival</dt><dd>Off</dd></div>
                </dl>
                <ERPActionBar align="start">
                  <ERPSecondaryAction onClick={handleRetentionPreview} loading={isPreviewingRetention} loadingLabel="Checking...">
                    Preview retention
                  </ERPSecondaryAction>
                </ERPActionBar>
                {retentionError ? <ERPNotice tone="error" message={retentionError} compact /> : null}
                {retentionPreview ? (
                  <>
                    <dl className="retention-summary">
                      <div><dt>Checks eligible for archival</dt><dd>{retentionPreview.raw.eligible.toLocaleString()}</dd></div>
                      <div><dt>Checks protected by incidents</dt><dd>{retentionPreview.raw.protected.toLocaleString()}</dd></div>
                      <div><dt>Expired hourly summaries</dt><dd>{retentionPreview.expiry.hourly.toLocaleString()}</dd></div>
                      <div><dt>Expired daily summaries</dt><dd>{retentionPreview.expiry.daily.toLocaleString()}</dd></div>
                      <div><dt>Eligible read notifications</dt><dd>{retentionPreview.expiry.notifications.toLocaleString()}</dd></div>
                      <div><dt>Eligible suppressed alerts</dt><dd>{retentionPreview.expiry.suppressedEvents.toLocaleString()}</dd></div>
                    </dl>
                    <p className="muted">Checked {formatDateTime(retentionPreview.previewedAt)}. No records changed.</p>
                  </>
                ) : null}
                <ERPNotice tone="info" compact message="Archival is disabled pending backup and restoration verification." />
              </StackGroup>
            </ErpPanel>
          ) : null}

          <StackGroup>
            <SyncReviewPanel
              title="Offline sync review"
              items={syncReview.items}
              summary={syncReview}
              loading={syncReview.loading}
              error={syncReview.error || retryQueuedActionError || cancelQueuedActionError}
              onRefresh={syncReview.refresh}
              onRetry={retryQueuedAction}
              onCancel={cancelQueuedAction}
              onResolve={resolveQueuedAction}
              retryingId={retryingQueuedActionId}
              cancellingId={cancellingQueuedActionId}
              resolvingId={syncResolvingId}
            />
            {syncActivityItems.length > 0 ? (
              <ERPActivityFeed
                title="Recent sync activity"
                
                items={syncActivityItems}
                emptyMessage="No sync activity yet."
                compact
              />
            ) : null}
          </StackGroup>
        </>
      ) : null}
      <p className="muted">
        Dev ERP {__DEV_ERP_VERSION__}{__DEV_ERP_COMMIT__ ? ` (${__DEV_ERP_COMMIT__})` : ""}
      </p>
    </section>
  );
};

export default Settings;
