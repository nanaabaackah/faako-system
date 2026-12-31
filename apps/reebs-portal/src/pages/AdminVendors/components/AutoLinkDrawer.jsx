import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AnimatedLoadingState,
  ERPActionBar,
  ERPDrawer,
  ERPFormNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  useToast,
} from "@faako/ui";
import { reebsApiResponse } from "../../../api/client";
import { useConfirm } from "../../../hooks/useConfirm";

const linkKey = (productId, vendorId) => `${productId}:${vendorId}`;

const sendAutoLink = (body) =>
  reebsApiResponse("/api/vendors", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

// Auto-link (D4, SU-05): a word-matching preview of product links from each
// supplier's "supplied items". Nothing is linked until staff tick and apply.
export default function AutoLinkDrawer({ open, onClose, onApplied }) {
  const confirm = useConfirm();
  const { pushToast } = useToast();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [applying, setApplying] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");
    setSelected(new Set());
    try {
      const response = await sendAutoLink({ action: "autolink-preview" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "Could not prepare the auto-link preview.");
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setError(err.message || "Could not prepare the auto-link preview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadPreview();
  }, [loadPreview, open]);

  const proposals = useMemo(() => (Array.isArray(preview?.proposals) ? preview.proposals : []), [preview]);
  const allKeys = useMemo(
    () => proposals.flatMap((proposal) => proposal.matches.map((match) => linkKey(proposal.productId, match.vendorId))),
    [proposals]
  );

  if (!open) return null;

  const toggle = (key) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allSelected = allKeys.length > 0 && allKeys.every((key) => selected.has(key));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(allKeys));

  const requestClose = async () => {
    if (selected.size && !(await confirm({
      title: "Close without linking?",
      message: "The links you ticked have not been applied.",
      confirmLabel: "Close",
      cancelLabel: "Keep choosing",
    }))) return;
    onClose();
  };

  const apply = async () => {
    const links = Array.from(selected).map((key) => {
      const [productId, vendorId] = key.split(":").map(Number);
      return { productId, vendorId };
    });
    if (!links.length) return;
    setApplying(true);
    try {
      const response = await sendAutoLink({ action: "autolink-apply", links });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409) {
        // A product or supplier changed since the preview; nothing was linked.
        pushToast({ tone: "warning", title: "Preview out of date", message: data?.error || "Some items changed. The preview has been refreshed." });
        await loadPreview();
        return;
      }
      if (!response.ok) throw new Error(data?.error || "Could not apply these links.");
      pushToast({ tone: "success", title: "Products linked", message: data?.message || "The chosen links were applied." });
      onApplied?.(data);
      onClose();
    } catch (err) {
      pushToast({ tone: "danger", title: "Links not applied", message: err.message || "Could not apply these links." });
    } finally {
      setApplying(false);
    }
  };

  const footer = (
    <ERPActionBar align="end">
      <ERPSecondaryAction onClick={requestClose} disabled={applying}>Cancel</ERPSecondaryAction>
      <ERPPrimaryAction onClick={apply} loading={applying} loadingLabel="Linking..." disabled={!selected.size || loading}>
        {selected.size ? `Link ${selected.size} ${selected.size === 1 ? "match" : "matches"}` : "Link selected"}
      </ERPPrimaryAction>
    </ERPActionBar>
  );

  return (
    <ERPDrawer
      open
      side="right"
      className="supplier-drawer supplier-autolink-drawer"
      title="Auto-link products"
      description="Matches in-stock product names against each active supplier's supplied items. Nothing is linked until you tick a match and apply it."
      closeLabel="Close auto-link"
      closeDisabled={applying}
      onClose={requestClose}
      footer={footer}
    >
      {loading ? (
        <AnimatedLoadingState compact className="admin-module-loading" title="Finding matches" message="Comparing product names with supplied items." variant="detail" />
      ) : null}
      {error ? (
        <ERPFormNotice tone="danger" title="Preview unavailable" onDismiss={() => setError("")}>
          {error}
        </ERPFormNotice>
      ) : null}

      {!loading && preview ? (
        <>
          <ERPFormNotice tone="info" title={preview.message}>
            {preview.skippedCount
              ? `${preview.skippedCount} in-stock ${preview.skippedCount === 1 ? "product already has" : "products already have"} a supplier and ${preview.skippedCount === 1 ? "is" : "are"} left alone.`
              : "Products that already have a supplier are left alone."}
            {preview.truncated ? ` Showing the first ${proposals.length}; apply these, then preview again for the rest.` : ""}
          </ERPFormNotice>

          {proposals.length ? (
            <section className="supplier-autolink" aria-label="Suggested links">
              <label className="supplier-autolink-all">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                <span>Select all {allKeys.length} {allKeys.length === 1 ? "match" : "matches"}</span>
              </label>
              <ul className="supplier-autolink-list">
                {proposals.map((proposal) => (
                  <li key={proposal.productId}>
                    <div className="supplier-autolink-product">
                      <strong>{proposal.productName}</strong>
                      <span>Qty {proposal.stock}</span>
                    </div>
                    <ul className="supplier-autolink-matches">
                      {proposal.matches.map((match) => {
                        const key = linkKey(proposal.productId, match.vendorId);
                        return (
                          <li key={key}>
                            <label>
                              <input
                                type="checkbox"
                                checked={selected.has(key)}
                                onChange={() => toggle(key)}
                                aria-label={`Link ${proposal.productName} to ${match.vendorName}`}
                              />
                              <span>
                                {match.vendorName}
                                <small>Matched on “{match.matchedOn}”</small>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </ERPDrawer>
  );
}
