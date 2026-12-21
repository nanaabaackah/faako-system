import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { DateField, TimeField } from "./Fields";
import { Button } from "./Primitives";

type ValueProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> & { label: ReactNode; hint?: ReactNode; error?: ReactNode };
function FieldMessage({ id, hint, error }: { id: string; hint?: ReactNode; error?: ReactNode }) {
  return <>{hint && <span id={id + "-hint"} className="ui-choice__hint">{hint}</span>}{error && <span id={id + "-error"} className="ui-choice__error">{error}</span>}</>;
}
function description(id: string, hint: ReactNode, error: ReactNode, external?: string) {
  return [external, hint ? id + "-hint" : null, error ? id + "-error" : null].filter(Boolean).join(" ") || undefined;
}
export const RangeField = forwardRef<HTMLInputElement, ValueProps>(function RangeField({ label, hint, error, id, className = "", "aria-describedby": describedBy, "aria-invalid": invalid, ...props }, ref) {
  const generatedId = useId(); const fieldId = id || generatedId;
  return <div className={"ui-value-field " + className}><label className="ui-field__label" htmlFor={fieldId}>{label}</label>
    <input {...props} id={fieldId} ref={ref} type="range" className="ui-range" aria-describedby={description(fieldId, hint, error, describedBy)} aria-invalid={error ? true : invalid}/>
    <FieldMessage id={fieldId} hint={hint} error={error}/></div>;
});
export function NumberStepper({ label, value, onValueChange, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, disabled = false }: {
  label: string; value: number | ""; onValueChange: (value: number | "") => void; min?: number; max?: number; step?: number; disabled?: boolean;
}) {
  const id = useId();
  const update = (next: number) => { if (Number.isFinite(next)) onValueChange(Math.min(max, Math.max(min, Number(next.toPrecision(15))))); };
  const current = value === "" ? min : value;
  return <div className="ui-value-field"><label className="ui-field__label" htmlFor={id}>{label}</label><div className="ui-number-stepper">
    <Button type="button" variant="secondary" disabled={disabled || current <= min} aria-label={"Decrease " + label} onClick={() => update(current - step)}>−</Button>
    <input id={id} type="number" value={value} min={min} max={max} step={step} disabled={disabled} onChange={event => { if (event.target.value === "") onValueChange(""); else if (Number.isFinite(event.target.valueAsNumber)) onValueChange(event.target.valueAsNumber); }}/>
    <Button type="button" variant="secondary" disabled={disabled || current >= max} aria-label={"Increase " + label} onClick={() => update(current + step)}>+</Button>
  </div></div>;
}
export const ColorField = forwardRef<HTMLInputElement, ValueProps>(function ColorField({ label, hint, error, id, className = "", "aria-describedby": describedBy, "aria-invalid": invalid, ...props }, ref) {
  const generatedId = useId(); const fieldId = id || generatedId;
  return <div className={"ui-value-field " + className}><label className="ui-field__label" htmlFor={fieldId}>{label}</label>
    <div className="ui-color-control"><input {...props} id={fieldId} ref={ref} type="color" aria-describedby={description(fieldId, hint, error, describedBy)} aria-invalid={error ? true : invalid}/><span aria-hidden="true">{typeof props.value === "string" ? props.value : "Choose colour"}</span></div>
    <FieldMessage id={fieldId} hint={hint} error={error}/></div>;
});
export const FileUpload = forwardRef<HTMLInputElement, Omit<ValueProps, "value" | "defaultValue"> & { progress?: number; onCancelUpload?: () => void }>(function FileUpload({ label, hint, error, id, className = "", progress, onCancelUpload, "aria-describedby": describedBy, "aria-invalid": invalid, ...props }, ref) {
  const generatedId = useId(); const fieldId = id || generatedId;
  return <div className={"ui-value-field " + className}><label className="ui-field__label" htmlFor={fieldId}>{label}</label>
    <input {...props} id={fieldId} ref={ref} type="file" className="ui-file-upload" aria-describedby={description(fieldId, hint, error, describedBy)} aria-invalid={error ? true : invalid}/>
    {progress !== undefined && Number.isFinite(progress) && <progress className="ui-upload-progress" aria-label="Upload progress" value={Math.max(0, Math.min(100, progress))} max={100}/>}
    {onCancelUpload && <Button type="button" variant="secondary" onClick={onCancelUpload}>Cancel upload</Button>}
    <FieldMessage id={fieldId} hint={hint} error={error}/></div>;
});
// Local date/time value without implicit timezone conversion. Domain code owns timezone.
export function DateTimeField({ label, value, onValueChange, disabled = false }: { label: string; value: string; onValueChange: (value: string) => void; disabled?: boolean }) {
  const [date = "", time = ""] = value.split("T");
  return <fieldset className="ui-choice-group"><legend>{label}</legend><div className="ui-datetime-fields">
    <DateField label="Date" value={date} disabled={disabled} onChangeValue={next => onValueChange(next + "T" + time)}/>
    <TimeField label="Time" value={time} intervalMinutes={1} disabled={disabled} onChangeValue={next => { if (typeof next === "string") onValueChange(date + "T" + next); }}/>
  </div></fieldset>;
}
