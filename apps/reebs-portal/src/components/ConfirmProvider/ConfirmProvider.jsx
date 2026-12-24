import React, { useCallback, useEffect, useRef, useState } from "react";
import { ERPConfirmDialog } from "@faako/ui";
import { ConfirmContext } from "../../hooks/useConfirm";

// One confirmation dialog for the whole portal, replacing window.confirm.
// Mirrors Dev ERP's ConfirmProvider over the shared ERPConfirmDialog.
export default function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const pending = useRef(null);

  const settle = useCallback((confirmed) => {
    pending.current?.(confirmed);
    pending.current = null;
    setRequest(null);
  }, []);

  const confirm = useCallback((options) => new Promise((resolve) => {
    pending.current?.(false);
    pending.current = resolve;
    setRequest(options || {});
  }), []);

  // Page drawers behind this dialog also listen for Escape on the document.
  // Handle it first, so cancelling here never closes the form underneath.
  useEffect(() => {
    if (!request) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      settle(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [request, settle]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ERPConfirmDialog
        open={Boolean(request)}
        title={request?.title}
        message={request?.message}
        confirmLabel={request?.confirmLabel}
        cancelLabel={request?.cancelLabel || "Go back"}
        confirmTone={request?.tone || "danger"}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </ConfirmContext.Provider>
  );
}
