import { Checkbox } from "@faako/ui";

export default function TableSelectionCheckbox({ label, checked, mixed = false, onChange, disabled = false }) {
  return (
    <span onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <Checkbox compact aria-label={label} checked={checked} indeterminate={mixed} onChange={onChange} disabled={disabled}/>
    </span>
  );
}
