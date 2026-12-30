import Button from "./ActionButton.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { useEffect, useState } from "react";
import { InlineNotice, StatusPill, ERPConfirmDialog, SelectField, TextField, FileUpload, useToast } from "@faako/ui";
import { ADMIN_THEME_OPTIONS, readAdminPreferences, writeAdminPreferences } from "@faako/theme/adminPreferences";
import "../styles/account-settings.css";
import { staffDateTime } from "../lib/staffDates.js";
import { imageAccept, imageProblem, isImageFile, prepareImage } from "../lib/phonePhoto.js";

const roleLabel = role => role === "platform_admin" ? "Superadmin" : String(role || "staff").replaceAll("_", " ");
const migrationMessages = {
  invalid_key: "The migration key is missing or is not a canonical 43-character base64url key.",
  invalid_json: "The migration configuration is missing or is not valid JSON.",
  invalid_source_scope: "Check the staging organisation ID, Access team domain and audience. All references must resolve.",
  invalid_target_scope: "Check the production organisation ID, Access team domain and audience.",
  same_audience: "Staging and production Access audiences must be distinct.",
  invalid_authorization: "Check the release approval reference and ISO expiry date.",
  invalid_expiry: "The migration authorization has expired or is more than 24 hours ahead.",
  source_scope_mismatch: "The resolved staging configuration does not match the current workspace and Access application.",
  identity_mismatch: "The verified Access identity does not match the approved staging account.",
};
const panes = [
  ["profile", "My profile"], ["account", "Account settings"], ["appearance", "Appearance"], ["security", "Sign-in and security"],
];

export default function AccountSettings({ api, session, initialPane, onLogout, onHandoverCompleted, onSessionUpdate }) {
  const user = session.user;
  const { pushToast } = useToast();
  const [pane,setPane]=useState(panes.some(([id]) => id === initialPane) ? initialPane : "profile");
  const [form,setForm]=useState({ firstName:user.firstName||"",lastName:user.lastName||"",preferredName:user.preferredName||"",telephone:user.telephone||"",appearance:user.appearance||"system" });
  const [state,setState]=useState({busy:false,message:"",error:""});
  const finishProfileAction = (tone, title, message) => {
    setState({busy:false,message:"",error:""});
    pushToast({ tone, title, message });
  };
  const [photoProgress, setPhotoProgress] = useState(null);
  const [handover, setHandover] = useState(null);
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [migrationStatus, setMigrationStatus] = useState({ available: false });
  const migrationAvailable = migrationStatus.available === true;
  const [migration, setMigration] = useState({ busy: false, error: "" });
  useEffect(() => {
    let active = true;
    api.get("/api/auth/account-promotion/status", { responseMode: "data" })
      .then(data => { if (active) setMigrationStatus(data || { available: false }); })
      .catch(() => { if (active) setMigrationStatus({ available: false }); });
    return () => { active = false; };
  }, [api]);
  async function exportAccount() {
    setMigration({ busy: true, error: "" });
    try {
      const data = await api.post("/api/auth/account-promotion/export", {
        json: { confirmed: true }, responseMode: "data",
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data.bundle)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "twe-account-migration.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMigration({ busy: false, error: "" });
    } catch {
      setMigration({ busy: false, error: "Your account could not be exported. Check your release authorization." });
    }
  }
  useEffect(() => {
    let active = true;
    api.get("/api/agent/administration/handover", { responseMode: "data" })
      .then((data) => { if (active) setHandover(data.request || null); })
      .catch(() => { if (active) setHandover(null); });
    return () => { active = false; };
  }, [api]);
  const applyProfile = profile => {
    setForm({firstName:profile.firstName,lastName:profile.lastName,preferredName:profile.preferredName,telephone:profile.telephone,appearance:profile.appearance});
    writeAdminPreferences(user.reference,{...readAdminPreferences(user.reference),theme:profile.appearance});
    onSessionUpdate?.({...session,user:{...user,...profile}});
  };
  const saveProfile=async (next, operation = "profile")=>{
    if (state.busy) return false;
    setState({busy:true,operation,message:"",error:""});
    try {
      const result=await api.post("/api/auth/profile",{json:next,responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken}});
      applyProfile(result.profile); finishProfileAction("success", operation === "appearance" ? "Appearance saved" : "Profile updated"); return true;
    } catch(error) { finishProfileAction("error", operation === "appearance" ? "Appearance not saved" : "Profile not saved", error.message || "Your profile could not be saved."); return false; }
  };
  const expiresLabel = staffDateTime(session.expiresAt, "Check your session status");
  return <section className="account-workspace" aria-labelledby="profile-settings-heading" data-tour="account-settings">
    <header className="workspace-intro"><h2 id="profile-settings-heading">Profile &amp; settings</h2></header>
    <div className="account-summary">
      <ProfileAvatar user={user} size="large" />
      <div><h3>{user.displayName}</h3><p>{user.email} · {roleLabel(user.role)}</p></div>
      <StatusPill tone="success">Verified</StatusPill>
    </div>
    <nav className="account-settings-nav" aria-label="Profile and settings sections">
      {panes.map(([id,label])=><button key={id} type="button" aria-current={pane===id?"page":undefined} onClick={()=>setPane(id)}>{label}</button>)}
      <button type="button" onClick={()=>onLogout(false)}>Sign out</button>
    </nav>
    {pane==="profile" && <section className="workspace-panel profile-editor" aria-labelledby="my-profile-heading">
      <div className="profile-photo-editor">
        <ProfileAvatar user={user} size="large" />
        <div><h3 id="my-profile-heading">My profile</h3><p>Your photograph is private to the staff workspace.</p>
          <div className="editor-actions"><FileUpload className="profile-photo-picker" label="Choose photograph" accept={imageAccept()} disabled={state.busy} onChange={async event=>{
            let file=event.target.files?.[0]; if(!file || state.busy)return;
            if(!isImageFile(file)){event.target.value="";finishProfileAction("warning", "Choose a photograph", "Choose a JPEG, PNG, WebP or HEIC photo.");return;}
            setPhotoProgress(null);
            setState({busy:true,operation:"photo",message:"",error:""});
            // Avatars are small: any phone photo is resized to fit the 3 MiB limit.
            try{file=await prepareImage(file,{maxBytes:3*1024*1024,maxEdge:1600});}
            catch(error){event.target.value="";finishProfileAction("warning", "Photograph not saved", imageProblem(error, "3 MiB"));return;}
            try{const result=await api.upload("/api/auth/profile/photo",{body:file,onProgress:setPhotoProgress,headers:{"Content-Type":file.type,"X-CSRF-Token":session.csrfToken}});applyProfile(result.profile);finishProfileAction("success", "Profile photograph updated");}
            catch(error){finishProfileAction("error", "Photograph not saved", error.message || "The photograph could not be saved.");}
            event.target.value="";
          }}/>
          {user.hasPhoto&&<Button type="button" variant="ghost" disabled={state.busy} loading={state.operation === "remove-photo"} loadingLabel="Removing photograph…" onClick={async()=>{if(state.busy)return;setState({busy:true,operation:"remove-photo",message:"",error:""});try{const result=await api.post("/api/auth/profile/photo/remove",{json:{},responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken}});applyProfile(result.profile);finishProfileAction("success", "Profile photograph removed");}catch(error){finishProfileAction("error", "Photograph not removed", error.message || "The photograph could not be removed.");}}}>Remove photograph</Button>}</div>
          {state.operation === "photo" && <div className="profile-photo-progress" role="status" aria-live="polite">{photoProgress === 100 ? <><span className="twe-action-spinner" aria-hidden="true"/>Processing photograph…</> : <><span>Uploading photograph</span><progress aria-label="Photograph transfer progress" max="100" value={photoProgress ?? undefined}/>{photoProgress != null && <strong>{photoProgress}%</strong>}</>}</div>}
        </div>
      </div>
      <form className="profile-fields" onSubmit={async event=>{event.preventDefault();await saveProfile(form);}}>
        <TextField disabled={state.busy} label="First name" maxLength={80} value={form.firstName} onChange={event=>setForm({...form,firstName:event.target.value})}/>
        <TextField disabled={state.busy} label="Last name" maxLength={80} value={form.lastName} onChange={event=>setForm({...form,lastName:event.target.value})}/>
        <TextField disabled={state.busy} label="Preferred display name" maxLength={120} value={form.preferredName} onChange={event=>setForm({...form,preferredName:event.target.value})}/>
        <TextField disabled={state.busy} label="Telephone number (optional)" type="tel" maxLength={32} value={form.telephone} onChange={event=>setForm({...form,telephone:event.target.value})}/>
        <div className="editor-actions"><Button type="submit" variant="primary" disabled={state.busy} loading={state.operation === "profile"} loadingLabel="Saving profile…">Save profile</Button></div>
      </form>
    </section>}
    {pane==="account" && <section className="workspace-panel" aria-labelledby="account-details-heading"><h3 id="account-details-heading">Account settings</h3><dl className="account-details">
      <div><dt>Verified email</dt><dd>{user.email}</dd></div><div><dt>Assigned role</dt><dd>{roleLabel(user.role)}</dd></div><div><dt>Workspace</dt><dd>Travel With Ease</dd></div>
    </dl></section>}
    {pane==="account" && (migrationAvailable || migrationStatus.reason) && <section className="workspace-panel" aria-labelledby="account-migration-heading">
      <h3 id="account-migration-heading">Move account to production</h3>
      <p>Export your approved account and private profile details. Keep this file private and import it using your own production sign-in.</p>
      {migration.error && <InlineNotice tone="danger" title="Account export unsuccessful" message={migration.error}/>}
      {migrationAvailable ? <Button type="button" disabled={migration.busy} loading={migration.busy} onClick={exportAccount}>Export my account</Button> : <InlineNotice tone="warning" title="Migration configuration needs attention" message={migrationMessages[migrationStatus.reason] || "Contact your workspace administrator."}/> }
    </section>}
    {pane==="appearance" && <section className="workspace-panel" aria-labelledby="appearance-heading"><h3 id="appearance-heading">Appearance</h3>
      <SelectField label="Colour theme" disabled={state.busy} value={form.appearance} options={ADMIN_THEME_OPTIONS.map(option=>({...option,label:option.value==="system"?"Use device setting":option.label}))} onChangeValue={async value=>{const next={...form,appearance:value};setForm(next);await saveProfile(next, "appearance");}}/>
      {state.operation === "appearance" && <p role="status"><span className="twe-action-spinner" aria-hidden="true"/> Saving appearance…</p>}
    </section>}
    {pane==="security" && <section className="workspace-panel account-security" aria-labelledby="security-heading"><h3 id="security-heading">Sign-in and security</h3><p>Your verified identity and sign-in controls are managed through your approved work account.</p><p>Current session expires: {expiresLabel}</p><div className="editor-actions"><Button type="button" onClick={()=>onLogout(false)}>Sign out this device</Button><Button type="button" variant="danger" onClick={()=>setConfirmation({kind:"logout",title:"Sign out all devices?",message:"Every active Travel With Ease portal session for this account will end.",label:"Sign out all devices"})}>Sign out all devices</Button></div></section>}
    {handover && <section className="workspace-panel account-security" aria-labelledby="handover-approval-heading"><h3 id="handover-approval-heading">Staging developer handover</h3><p>Approval reference: <strong>{handover.approval_reference}</strong></p><p>You become Owner; the developer becomes Superadmin. Both sessions end.</p><p>Expires {staffDateTime(handover.expires_at)}.</p>{handover.can_approve?<Button type="button" variant="primary" disabled={handoverBusy} loading={handoverBusy} onClick={()=>setConfirmation({kind:"handover",title:"Approve staging handover?",message:"You will become Owner, the developer will become Superadmin, and both application sessions will end.",label:"Approve and sign out"})}>Approve handover and sign out</Button>:<p>Awaiting approval from the selected client. Do not share sign-in codes.</p>}</section>}
    <ERPConfirmDialog open={Boolean(confirmation)} title={confirmation?.title} message={confirmation?.message} confirmLabel={confirmation?.label} loading={handoverBusy} onCancel={()=>setConfirmation(null)} onConfirm={async()=>{const kind=confirmation?.kind;setConfirmation(null);if(kind==="logout"){onLogout(true);return;}if(kind==="handover"){setHandoverBusy(true);try{await api.post(`/api/agent/administration/handover/${handover.reference}/approve`,{json:{approved:true},responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken}});onHandoverCompleted();}catch(error){finishProfileAction("error", "Handover not approved", error.message || "The approval was not completed.");}finally{setHandoverBusy(false);}}}}/>
  </section>;
}
