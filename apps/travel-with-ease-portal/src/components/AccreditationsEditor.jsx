import { useState } from "react";
import { TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";
import MediaLibrary, { AssetThumbnail } from "./MediaLibrary.jsx";

export const MAX_ACCREDITATIONS = 24;

// About page accreditations: a name and a logo from the media library, with
// an optional link to the accrediting body.
export default function AccreditationsEditor({ api, session, body, change }) {
  const [picker, setPicker] = useState(null);
  const items = body.accreditations || [];
  const update = (id, patch) => change("accreditations", items.map(item => item.id === id ? { ...item, ...patch } : item));
  const move = (index, offset) => {
    const next = [...items];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    change("accreditations", next);
  };
  return <section className="twe-cms-entry-editor twe-accreditations-editor" aria-label="Accreditations">
    {items.length === 0 && <p className="workspace-caption">No accreditations yet. The section stays hidden on the website until you add one.</p>}
    {items.map((item, index) => <BuilderDisclosure key={item.id} title={item.name || `Accreditation ${index + 1}`}
      detail={`${index + 1} of ${items.length}`} initiallyOpen={!item.name || !item.logoId}>
      <fieldset className="cms-editor-group">
        <legend>Accreditation {index + 1}</legend>
        <TextField label="Name" value={item.name} maxLength={120} required
          onChange={event => update(item.id, { name: event.target.value })}/>
        <div className="twe-accreditations-editor__logo">
          <span className="twe-accreditations-editor__label">Logo</span>
          {item.logoId ? <AssetThumbnail api={api} id={item.logoId} configured logo/> : <p className="workspace-caption">No logo chosen.</p>}
          <Button type="button" icon="media" onClick={() => setPicker(item.id)}>{item.logoId ? "Change logo" : "Choose logo"}</Button>
        </div>
        <TextField label="Link (optional)" type="url" value={item.url} maxLength={500} placeholder="https://"
          pattern="https://.+" title="Enter a secure link starting with https://."
          onChange={event => update(item.id, { url: event.target.value.trim() })}/>
        <div className="editor-actions">
          <Button type="button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</Button>
          <Button type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)}>Move down</Button>
          <Button type="button" onClick={() => change("accreditations", items.filter(entry => entry.id !== item.id))}>Remove accreditation</Button>
        </div>
      </fieldset>
    </BuilderDisclosure>)}
    <Button type="button" disabled={items.length >= MAX_ACCREDITATIONS}
      onClick={() => change("accreditations", [...items, { id: crypto.randomUUID(), name: "", logoId: null, url: "" }])}>
      Add accreditation
    </Button>
    {picker && <MediaLibrary key={picker} api={api} session={session} assetKind="brand" logoMode
      modalTitle="Choose accreditation logo" initialMediaId={items.find(item => item.id === picker)?.logoId || undefined}
      onClose={() => setPicker(null)}
      onSelect={asset => { update(picker, { logoId: asset.id }); setPicker(null); }}/>}
  </section>;
}
