import React, { useEffect, useState } from "react";
import {
  ERPActionBar,
  ERPDangerAction,
  ERPModal,
  ERPPrimaryAction,
  ERPSecondaryAction,
  SelectField,
  TextField,
} from "@faako/ui";

// Replaces the browser prompts on Product setup (RB-14). One dialog asks either for
// a new name ("rename") or for a destination picked from a list ("choose"), so nobody
// has to type a product or category name exactly to move items.
export default function ProductSetupDialog({ request, onClose }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setValue(request?.initialValue ? String(request.initialValue) : "");
    setError("");
  }, [request]);

  if (!request) return null;

  const isRename = request.kind === "rename";
  const ConfirmAction = request.tone === "danger" ? ERPDangerAction : ERPPrimaryAction;

  const submit = (event) => {
    event?.preventDefault();
    const nextValue = String(value || "").trim();
    if (!nextValue) {
      setError(isRename ? "Enter a name." : "Choose where the items go.");
      return;
    }
    if (isRename && nextValue === String(request.initialValue || "").trim()) {
      onClose();
      return;
    }
    onClose();
    request.onSubmit(nextValue);
  };

  return (
    <ERPModal
      open
      size="sm"
      title={request.title}
      description={request.description}
      onClose={onClose}
      footer={
        <ERPActionBar align="end">
          <ERPSecondaryAction onClick={onClose}>Cancel</ERPSecondaryAction>
          <ConfirmAction type="submit" form="product-setup-dialog-form">
            {request.confirmLabel || "Save"}
          </ConfirmAction>
        </ERPActionBar>
      }
    >
      <form id="product-setup-dialog-form" onSubmit={submit} noValidate>
        {isRename ? (
          <TextField
            label={request.label}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
            error={error}
            maxLength={120}
            autoComplete="off"
            data-dialog-initial-focus
          />
        ) : (
          <SelectField
            label={request.label}
            value={value}
            onChangeValue={(nextValue) => {
              setValue(String(nextValue));
              setError("");
            }}
            error={error}
            placeholder={request.placeholder || "Choose one"}
            options={(request.options || []).map((option) => ({
              value: String(option.value),
              label: option.label,
            }))}
          />
        )}
      </form>
    </ERPModal>
  );
}
