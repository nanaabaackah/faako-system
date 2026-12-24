import { createContext, useContext } from "react";

export const ConfirmContext = createContext(null);

/**
 * Ask before a consequential action, instead of window.confirm:
 *   if (!(await confirm({ title, message, confirmLabel }))) return;
 * Resolves true only when the person presses the confirm button.
 */
export const useConfirm = () => {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside ConfirmProvider.");
  return confirm;
};
