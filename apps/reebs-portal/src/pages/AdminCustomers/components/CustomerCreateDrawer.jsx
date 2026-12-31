import React from "react";
import {
  ERPActionBar,
  ERPDrawer,
  ERPFormNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
} from "@faako/ui";
import CustomerFormFields from "./CustomerFormFields";

const CREATE_FORM_ID = "crm-create-customer-form";

// New customers open in the shared side panel, as Stock items do (CS-09).
export default function CustomerCreateDrawer({
  isOpen,
  createForm,
  createError,
  onCreateErrorClear,
  createSaving,
  onClose,
  onSubmit,
  onFormChange,
}) {
  if (!isOpen) return null;

  return (
    <ERPDrawer
      open
      side="right"
      className="crm-drawer"
      title="New customer"
      closeLabel="Close new customer"
      closeDisabled={createSaving}
      onClose={onClose}
      footer={(
        <ERPActionBar align="end">
          <ERPSecondaryAction onClick={onClose} disabled={createSaving}>
            Cancel
          </ERPSecondaryAction>
          <ERPPrimaryAction type="submit" form={CREATE_FORM_ID} loading={createSaving} loadingLabel="Saving...">
            Add customer
          </ERPPrimaryAction>
        </ERPActionBar>
      )}
    >
      <form id={CREATE_FORM_ID} className="crm-form" onSubmit={onSubmit}>
        {createError ? (
          <ERPFormNotice tone="danger" title="Customer not added" onDismiss={onCreateErrorClear}>
            {createError}
          </ERPFormNotice>
        ) : null}
        <CustomerFormFields form={createForm} onChange={onFormChange} idPrefix="create-customer" />
      </form>
    </ERPDrawer>
  );
}
