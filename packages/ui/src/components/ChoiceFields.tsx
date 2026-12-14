import { forwardRef, useId, useLayoutEffect, useRef, type InputHTMLAttributes, type ReactNode, type FieldsetHTMLAttributes } from "react";

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  compact?: boolean;
};
type CheckboxProps = ChoiceProps & { indeterminate?: boolean };

function choiceDescription(id: string, hint: ReactNode, error: ReactNode, describedBy?: string) {
  return [describedBy, hint ? id + "-hint" : null, error ? id + "-error" : null].filter(Boolean).join(" ") || undefined;
}

const Choice = forwardRef<HTMLInputElement, ChoiceProps & { kind: "checkbox" | "radio" | "switch"; indeterminate?: boolean }>(function Choice({
  kind, indeterminate = false, label, hint, error, compact = false, id, className = "", disabled, required,
  "aria-describedby": describedBy, "aria-invalid": invalid, ...props
}, forwardedRef) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const description = choiceDescription(fieldId, hint, error, describedBy);
  useLayoutEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = kind === "checkbox" && indeterminate;
  });
  return <span className={["ui-choice", "ui-choice--" + kind, compact && "ui-choice--compact", className].filter(Boolean).join(" ")}>
    <label className="ui-choice__label" htmlFor={fieldId}>
      <input {...props} ref={node => { inputRef.current = node; if (typeof forwardedRef === "function") forwardedRef(node); else if (forwardedRef) forwardedRef.current = node; }}
        id={fieldId} className="ui-choice__input" type={kind === "radio" ? "radio" : "checkbox"}
        role={kind === "switch" ? "switch" : undefined} disabled={disabled} required={required}
        aria-invalid={error ? true : invalid} aria-describedby={description} aria-checked={kind === "checkbox" && indeterminate ? "mixed" : props["aria-checked"]} />
      <span className="ui-choice__indicator" aria-hidden="true">
        {kind === "checkbox" && <svg viewBox="0 0 20 20" fill="none" focusable="false"><path className="ui-choice__check" d="m5 10 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><path className="ui-choice__mixed" d="M5 10h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>}
      </span>
      {label != null && <span className="ui-choice__text">{label}{required && <span aria-hidden="true" className="ui-field__required"> *</span>}</span>}
    </label>
    {hint && <span id={fieldId + "-hint"} className="ui-choice__hint">{hint}</span>}
    {error && <span id={fieldId + "-error"} className="ui-choice__error">{error}</span>}
  </span>;
});

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(props, ref) {
  return <Choice {...props} ref={ref} kind="checkbox"/>;
});
export const Radio = forwardRef<HTMLInputElement, ChoiceProps>(function Radio(props, ref) {
  return <Choice {...props} ref={ref} kind="radio"/>;
});
export const Switch = forwardRef<HTMLInputElement, ChoiceProps>(function Switch(props, ref) {
  return <Choice {...props} ref={ref} kind="switch"/>;
});

type GroupProps = FieldsetHTMLAttributes<HTMLFieldSetElement> & { legend: ReactNode; hint?: ReactNode; error?: ReactNode; direction?: "row" | "column" };
function ChoiceGroup({ legend, hint, error, direction = "column", children, className = "", "aria-describedby": describedBy, ...props }: GroupProps) {
  const id = useId();
  return <fieldset {...props} className={["ui-choice-group", "ui-choice-group--" + direction, className].filter(Boolean).join(" ")}
    aria-describedby={choiceDescription(id, hint, error, describedBy)} aria-invalid={error ? true : props["aria-invalid"]}>
    <legend>{legend}</legend>
    <div className="ui-choice-group__items">{children}</div>
    {hint && <span id={id + "-hint"} className="ui-choice__hint">{hint}</span>}
    {error && <span id={id + "-error"} className="ui-choice__error">{error}</span>}
  </fieldset>;
}
export function CheckboxGroup(props: GroupProps) { return <ChoiceGroup {...props}/>; }
export function RadioGroup(props: GroupProps) { return <ChoiceGroup {...props}/>; }
