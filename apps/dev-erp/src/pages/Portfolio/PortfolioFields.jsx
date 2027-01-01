import { Checkbox, ERPIconAction, ERPNotice, ERPSecondaryAction, SelectField, TextField, TextareaField } from "@faako/ui";
import { FiArrowDown, FiArrowUp, FiPlus, FiTrash2 } from "react-icons/fi";
import { DraftImage } from "./PortfolioImageField";
import { getAt } from "./usePortfolioDraft";

const STATUS_TEXT = {
  saved: "All changes saved",
  saving: "Saving",
  pending: "Unsaved changes",
};

/** One line in the page header saying whether edits are saved. Problems show as notices. */
export function SaveStatus({ draft }) {
  const { saveState, saveError, issues, reload } = draft;
  if (saveState === "conflict") {
    return <ERPNotice tone="warning" title="Saved from somewhere else" message="This draft changed in another tab or by someone else. Reload to see the latest version; edits made here since then are not saved."
      actions={<ERPSecondaryAction onClick={reload}>Reload</ERPSecondaryAction>} />;
  }
  if (saveState === "invalid") {
    return <ERPNotice tone="warning" title="Not saved" message={`Fix ${issues.length === 1 ? "the problem" : `${issues.length} problems`} shown below to save.`} />;
  }
  if (saveState === "error") return <ERPNotice tone="error" title="Not saved" message={saveError} />;
  return <p className="portfolio-save-status muted" role="status">{STATUS_TEXT[saveState]}</p>;
}

/** A text field bound to one value in the draft, showing that value's problem if it has one. */
export function DraftText({ draft, path, label, multiline = false, rows = 3, hint, type = "text" }) {
  const Field = multiline ? TextareaField : TextField;
  return (
    <Field fieldClassName="form-field" label={label} hint={hint} type={multiline ? undefined : type} rows={multiline ? rows : undefined}
      value={getAt(draft.content, path) ?? ""} error={draft.issueAt(path)}
      onChange={(event) => draft.update(path, type === "number" ? Number(event.target.value) : event.target.value)} />
  );
}

export function DraftSelect({ draft, path, label, options, numeric = false }) {
  return (
    <SelectField fieldClassName="form-field" label={label} value={String(getAt(draft.content, path) ?? "")} error={draft.issueAt(path)}
      onChange={(event) => draft.update(path, numeric ? Number(event.target.value) : event.target.value)}>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </SelectField>
  );
}

/** A yes/no value. Unticked removes the field, so optional flags stay absent rather than false. */
export function DraftCheckbox({ draft, path, label }) {
  const value = getAt(draft.content, path);
  const parentPath = path.slice(0, -1);
  const key = path.at(-1);
  return (
    <Checkbox label={label} checked={Boolean(value)} onChange={(event) => {
      const { [key]: _removed, ...rest } = getAt(draft.content, parentPath) || {};
      draft.update(parentPath, event.target.checked ? { ...rest, [key]: true } : rest);
    }} />
  );
}

function RowActions({ index, count, onMove, onRemove, itemLabel }) {
  return (
    <div className="portfolio-row-actions">
      <ERPIconAction size="sm" label={`Move ${itemLabel} ${index + 1} up`} disabled={index === 0} onClick={() => onMove(index, -1)}><FiArrowUp /></ERPIconAction>
      <ERPIconAction size="sm" label={`Move ${itemLabel} ${index + 1} down`} disabled={index === count - 1} onClick={() => onMove(index, 1)}><FiArrowDown /></ERPIconAction>
      <ERPIconAction size="sm" label={`Remove ${itemLabel} ${index + 1}`} onClick={() => onRemove(index)}><FiTrash2 /></ERPIconAction>
    </div>
  );
}

const useListActions = (draft, path) => {
  const items = getAt(draft.content, path) || [];
  const set = (next) => draft.update(path, next);
  return {
    items,
    add: (item) => set([...items, item]),
    remove: (index) => set(items.filter((_, position) => position !== index)),
    move: (index, step) => {
      const next = [...items];
      [next[index], next[index + step]] = [next[index + step], next[index]];
      set(next);
    },
  };
};

/** A list of short texts, such as skills or focus areas; with image, a list of site images. */
export function StringList({ draft, path, label, itemLabel, addLabel, image = false }) {
  const { items, add, remove, move } = useListActions(draft, path);
  return (
    <fieldset className="portfolio-list">
      <legend>{label}</legend>
      {items.map((item, index) => (
        <div className="portfolio-list__row" key={index}>
          {image
            ? <DraftImage draft={draft} path={[...path, index]} label={`${itemLabel} ${index + 1}`} />
            : <TextField fieldClassName="form-field" label={`${itemLabel} ${index + 1}`} value={item} error={draft.issueAt([...path, index])}
              onChange={(event) => draft.update([...path, index], event.target.value)} />}
          <RowActions index={index} count={items.length} onMove={move} onRemove={remove} itemLabel={itemLabel.toLowerCase()} />
        </div>
      ))}
      <ERPSecondaryAction icon={<FiPlus aria-hidden="true" />} onClick={() => add("")}>{addLabel}</ERPSecondaryAction>
    </fieldset>
  );
}

/**
 * A list of records with the same fields, such as statistics or contact links.
 * fields: [{ key (may be dotted, e.g. "cta.label"), label, multiline?, image?: true, options?: [[value, text]], checkbox?: true, list?: { itemLabel, addLabel } }]
 */
export function RecordList({ draft, path, label, itemLabel, addLabel, fields, newItem, titleOf }) {
  const { items, add, remove, move } = useListActions(draft, path);
  // A field key may reach one level down, such as "cta.label".
  const fieldPath = (index, field) => [...path, index, ...field.key.split(".")];
  return (
    <fieldset className="portfolio-list">
      <legend>{label}</legend>
      {items.map((item, index) => (
        <div className="portfolio-record" key={index}>
          <div className="portfolio-record__head">
            <strong>{titleOf?.(item) || `${itemLabel} ${index + 1}`}</strong>
            <RowActions index={index} count={items.length} onMove={move} onRemove={remove} itemLabel={itemLabel.toLowerCase()} />
          </div>
          {draft.issueAt([...path, index]) ? <p className="ui-field__message ui-field__message--error">{draft.issueAt([...path, index])}</p> : null}
          <div className="portfolio-record__fields">
            {fields.filter((field) => !field.list && !field.checkbox && !field.image).map((field) => (field.options
              ? <DraftSelect key={field.key} draft={draft} path={fieldPath(index, field)} label={field.label} options={field.options} />
              : <DraftText key={field.key} draft={draft} path={fieldPath(index, field)} label={field.label} multiline={field.multiline} />))}
          </div>
          <div className="portfolio-record__fields">
            {fields.filter((field) => field.image).map((field) => (
              <DraftImage key={field.key} draft={draft} path={fieldPath(index, field)} label={field.label} />
            ))}
          </div>
          {fields.filter((field) => field.checkbox).map((field) => (
            <DraftCheckbox key={field.key} draft={draft} path={fieldPath(index, field)} label={field.label} />
          ))}
          {fields.filter((field) => field.list).map((field) => (
            <StringList key={field.key} draft={draft} path={fieldPath(index, field)} label={field.label} itemLabel={field.list.itemLabel} addLabel={field.list.addLabel} />
          ))}
        </div>
      ))}
      <ERPSecondaryAction icon={<FiPlus aria-hidden="true" />} onClick={() => add(newItem())}>{addLabel}</ERPSecondaryAction>
    </fieldset>
  );
}
