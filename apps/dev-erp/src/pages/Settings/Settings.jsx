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
  ERPActionBar,
  ERPActivityFeed,
  AnimatedLoadingState,
  ERPNotice,
  ERPSecondaryAction,
  ErpPanel,
  ErpPanelHeader,
  StackGroup,
} from "@faako/ui";
import { apiGet, apiPost, ApiError } from "../../api/client";
import { readStoredSessionUser } from "../../utils/authSession";
import { formatDateTime } from "../../utils/formatters";

/* global __DEV_ERP_VERSION__, __DEV_ERP_COMMIT__ */

const describeArchival = (run) => {
  if (!run) return "Not run since the server last started";
  const when = formatDateTime(run.at);
  if (run.failed) return `${when}: failed, nothing from the failed batch was removed`;
  if (run.skipped) return `${when}: skipped, another run was in progress`;
  const expired = Object.values(run.expired).reduce((total, count) => total + count, 0);
  return `${when}: ${run.archivedChecks.toLocaleString()} checks summarised, ${expired.toLocaleString()} old records removed${run.complete ? "" : ", more tonight"}`;
};

const Settings = () => {
  const [isLoading, setIsLoading] = useState(true);
  const initialPageLoading = useInitialPageLoading(isLoading);
  const [loadError, setLoadError] = useState("");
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
    let active = true;
    // Retention is a platform setting, so other admins do not get it.
    apiGet("/api/alerts/preferences", { fallbackMessage: "Unable to load data retention" })
      .then((payload) => { if (active) setRetention(payload.retention ?? null); })
      .catch((err) => {
        if (active && !(err instanceof ApiError && err.status === 403)) setLoadError(err.message);
      })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; };
  }, []);

  const handleRetentionPreview = async () => {
    if (isPreviewingRetention || !retention) return;
    setIsPreviewingRetention(true);
    setRetentionError("");
    setRetentionPreview(null);
    try {
      const preview = await apiPost("/api/alerts/retention/preview", {}, { fallbackMessage: "Unable to preview retention." });
      setRetentionPreview(preview);
    } catch (err) {
      setRetentionError(err.message);
    } finally {
      setIsPreviewingRetention(false);
    }
  };

  if (initialPageLoading) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading settings" message="" className="dev-erp-page-skeleton" />;

  return (
    <section className="page">
      <header className="page-header">
        <div><h1>General</h1></div>
      </header>

      {loadError ? <ERPNotice compact tone="error" title="Settings unavailable" message={loadError} /> : null}
      {!isLoading ? (
        <>
          {retention ? (
            <ErpPanel>
              <ErpPanelHeader title="Data retention" />
              <StackGroup>
                <dl className="retention-summary">
                  <div><dt>Raw monitoring history</dt><dd>{retention.retentionDays} days</dd></div>
                  <div><dt>Hourly summaries</dt><dd>{retention.hourlyRetentionDays} days</dd></div>
                  <div><dt>Daily summaries</dt><dd>{retention.dailyRetentionDays} days</dd></div>
                  <div><dt>Daily preview</dt><dd>{retention.previewScheduled ? "2 am GMT" : "Off"}</dd></div>
                  <div><dt>Automatic archival</dt><dd>{retention.deletionEnabled ? "On, nightly at 2 am GMT" : "Off"}</dd></div>
                  {retention.deletionEnabled ? <div><dt>Last archival</dt><dd>{describeArchival(retention.lastArchival)}</dd></div> : null}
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
                <ERPNotice tone="info" compact message={retention.deletionEnabled
                  ? `Backup restore checked on ${retention.backupVerifiedOn}. Each night, checks older than ${retention.retentionDays} days become hourly and daily summaries and are then deleted. Checks for a service with an open incident are kept.`
                  : "Archival is off until a backup restore has been checked. The date of that check is set on the server."} />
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
