import { useCallback, useRef, useState } from "react";
import { ERPConfirmDialog } from "@faako/ui";

// The shared confirm window in place of window.confirm (RW-15).
// `const [confirmDialog, confirm] = useConfirmDialog();` render `confirmDialog`,
// then `if (!(await confirm({ title, message, confirmLabel }))) return;`.
export function useConfirmDialog() {
  const [request, setRequest] = useState(null);
  const resolver = useRef(null);
  const settle = useCallback((answer) => {
    resolver.current?.(answer);
    resolver.current = null;
    setRequest(null);
  }, []);
  const confirm = useCallback((options) => new Promise((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setRequest(options);
  }), []);
  const dialog = (
    <ERPConfirmDialog
      open={Boolean(request)}
      title={request?.title || "Are you sure?"}
      message={request?.message || ""}
      confirmLabel={request?.confirmLabel || "Confirm"}
      cancelLabel={request?.cancelLabel || "Cancel"}
      confirmTone={request?.tone || "danger"}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  );
  return [dialog, confirm, Boolean(request)];
}

export default useConfirmDialog;
