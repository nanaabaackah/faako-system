import {
  useEffect,
  useId,
  useRef,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { IconsaxIcon } from "./IconsaxIcon";
import {
  ERPActionBar,
  ERPDangerAction,
  ERPIconAction,
  ERPPrimaryAction,
  ERPSecondaryAction,
} from "./ERPActions";

const joinClasses = (...values: Array<string | false | null | undefined>) =>
  values.filter(Boolean).join(" ");

// Dialog parts are plain divs. An aside element may not take role="dialog",
// and a header or footer element outside a sectioning element is read as the
// page's banner or contentinfo landmark, so the dialog would add a second one.
const renderDialogLayer = (content: ReactNode) =>
  typeof document === "undefined" ? content : createPortal(content, document.body);

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

type ERPDialogSize = "sm" | "md" | "lg" | "xl";

type ERPDialogBaseProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  open: boolean;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  closeOnEscape?: boolean;
  closeOnBackdrop?: boolean;
  closeDisabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  returnFocusRef?: { current: HTMLElement | null };
};

// A dialog opened on top of another (a confirm over an editor) owns the keys:
// the one underneath ignores Escape and Tab while focus is in the top layer.
const focusIsInAnotherDialog = (dialog?: HTMLElement | null) => {
  const active = typeof document === "undefined" ? null : document.activeElement;
  return Boolean(dialog && active instanceof HTMLElement && !dialog.contains(active)
    && active.closest('[role="dialog"], [role="alertdialog"]'));
};

function useDialogEscape(
  open: boolean,
  closeOnEscape: boolean,
  onClose?: () => void,
  dialogRef?: { current: HTMLElement | null },
) {
  useEffect(() => {
    if (!open || !closeOnEscape || !onClose) return undefined;

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (focusIsInAnotherDialog(dialogRef?.current)) return;
      // Faako field popovers own the first Escape. Do not discard the parent
      // form when the user only meant to close a select/date picker.
      if (dialogRef?.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
      event.stopPropagation();
      onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeOnEscape, dialogRef, onClose, open]);
}

function useDialogFocus(
  open: boolean,
  dialogRef: { current: HTMLElement | null },
  returnFocusRef?: { current: HTMLElement | null },
) {
  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;

    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const explicitReturnTarget = returnFocusRef?.current;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusableElements = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => element.getClientRects().length > 0 && element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[hidden], [inert], [aria-hidden=true]"),
      );

    const focusFrame = window.requestAnimationFrame(() => {
      if (dialog.contains(document.activeElement)) return;
      const preferred =
        getFocusableElements().find(element => element.hasAttribute("data-dialog-initial-focus"))
        || getFocusableElements()[0]
        || dialog;
      preferred.focus({ preventScroll: true });
    });

    const containFocus = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) return;
      if (focusIsInAnotherDialog(dialog)) return;
      if (dialog.querySelector('[aria-haspopup][aria-expanded="true"]')) return;

      const focusable = getFocusableElements();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", containFocus);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", containFocus);
      document.body.style.overflow = previousBodyOverflow;
      const returnTarget = explicitReturnTarget?.isConnected ? explicitReturnTarget : previouslyFocused;
      if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
    };
  }, [dialogRef, open, returnFocusRef]);
}

// Reuse the Faako dialog lifecycle without replacing approved legacy markup.
export function useERPDialog({ open, onClose }: { open: boolean; onClose?: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogEscape(open, true, onClose, dialogRef);
  useDialogFocus(open, dialogRef);
  return dialogRef;
}

function getDialogAria({
  title,
  description,
  titleId,
  descriptionId,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
}: {
  title?: ReactNode;
  description?: ReactNode;
  titleId: string;
  descriptionId: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
}) {
  return {
    "aria-label": ariaLabel || undefined,
    "aria-labelledby": ariaLabel ? undefined : ariaLabelledBy || (title ? titleId : undefined),
    "aria-describedby": ariaDescribedBy || (description ? descriptionId : undefined),
  };
}

export function ERPModal({
  open,
  className = "",
  title,
  description = "",
  children,
  footer = null,
  onClose,
  closeLabel = "Close dialog",
  closeOnEscape = true,
  closeOnBackdrop = false,
  closeDisabled = false,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  returnFocusRef,
  size = "md",
  ...props
}: ERPDialogBaseProps & {
  size?: ERPDialogSize;
}) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogEscape(open, closeOnEscape && !closeDisabled, onClose, dialogRef);
  useDialogFocus(open, dialogRef, returnFocusRef);

  if (!open) return null;

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (closeDisabled || !closeOnBackdrop || event.target !== event.currentTarget) return;
    onClose?.();
  };

  return renderDialogLayer(
    <div className="ui-erp-dialog-backdrop" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className={joinClasses("ui-erp-modal", `ui-erp-modal--${size}`, className)}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        {...getDialogAria({
          title,
          description,
          titleId,
          descriptionId,
          ariaLabel,
          ariaLabelledBy,
          ariaDescribedBy,
        })}
        {...props}
      >
        <div className="ui-erp-dialog__header">
          <div>
            {title ? <h2 id={titleId}>{title}</h2> : null}
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          {onClose ? (
            <ERPIconAction className="ui-erp-dialog__close" label={closeLabel} disabled={closeDisabled} onClick={onClose}>
              <IconsaxIcon name="CloseCircle" />
            </ERPIconAction>
          ) : null}
        </div>
        <div className="ui-erp-dialog__body">{children}</div>
        {footer ? <div className="ui-erp-dialog__footer">{footer}</div> : null}
      </div>
    </div>,
  );
}

export function ERPDrawer({
  open,
  className = "",
  title,
  description = "",
  children,
  footer = null,
  onClose,
  closeLabel = "Close drawer",
  closeOnEscape = true,
  closeOnBackdrop = false,
  closeDisabled = false,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  returnFocusRef,
  side = "right",
  ...props
}: ERPDialogBaseProps & {
  side?: "right" | "left" | "bottom";
}) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;
  const drawerRef = useRef<HTMLDivElement>(null);
  useDialogEscape(open, closeOnEscape && !closeDisabled, onClose, drawerRef);
  useDialogFocus(open, drawerRef, returnFocusRef);

  if (!open) return null;

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (closeDisabled || !closeOnBackdrop || event.target !== event.currentTarget) return;
    onClose?.();
  };

  return renderDialogLayer(
    <div
      className={joinClasses("ui-erp-dialog-backdrop", `ui-erp-dialog-backdrop--drawer-${side}`)}
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={drawerRef}
        className={joinClasses("ui-erp-drawer", `ui-erp-drawer--${side}`, className)}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        {...getDialogAria({
          title,
          description,
          titleId,
          descriptionId,
          ariaLabel,
          ariaLabelledBy,
          ariaDescribedBy,
        })}
        {...props}
      >
        <div className="ui-erp-dialog__header">
          <div>
            {title ? <h2 id={titleId}>{title}</h2> : null}
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          {onClose ? (
            <ERPIconAction className="ui-erp-dialog__close" label={closeLabel} disabled={closeDisabled} onClick={onClose}>
              <IconsaxIcon name="CloseCircle" />
            </ERPIconAction>
          ) : null}
        </div>
        <div className="ui-erp-dialog__body">{children}</div>
        {footer ? <div className="ui-erp-dialog__footer">{footer}</div> : null}
      </div>
    </div>,
  );
}

export function ERPConfirmDialog({
  open,
  title = "Confirm action",
  description = "",
  message = "",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmTone = "danger",
  loading = false,
  disabled = false,
  onConfirm,
  onCancel,
  onClose = onCancel,
  children = null,
  ...props
}: Omit<ERPDialogBaseProps, "footer" | "onClose" | "children"> & {
  message?: ReactNode;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  confirmTone?: "primary" | "danger";
  loading?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onClose?: () => void;
  children?: ReactNode;
}) {
  const ConfirmAction = confirmTone === "primary" ? ERPPrimaryAction : ERPDangerAction;

  return (
    <ERPModal
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      size="sm"
      role="alertdialog"
      footer={
        <ERPActionBar align="end">
          <ERPSecondaryAction
            data-dialog-initial-focus
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </ERPSecondaryAction>
          <ConfirmAction onClick={onConfirm} loading={loading} disabled={disabled}>
            {confirmLabel}
          </ConfirmAction>
        </ERPActionBar>
      }
      {...props}
      closeDisabled={loading || props.closeDisabled}
      aria-busy={loading || undefined}
    >
      {message ? <p className="ui-erp-confirm-dialog__message">{message}</p> : null}
      {children}
    </ERPModal>
  );
}
