import { imageAccept, imageProblem, isImageFile, isPhonePhoto, MAX_UPLOAD_BYTES, needsPreparation, prepareImage } from "../lib/phonePhoto.js";
import Button from "./ActionButton.jsx";
import NavigationIcon from "./NavigationIcon.jsx";
import "../styles/media-library.css";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  InlineNotice,
  Checkbox,
  FileUpload,
  TextField,
   AnimatedLoadingState,
  ERPConfirmDialog,
  ERPModal,
  useToast,
} from "@faako/ui";
import PreviewModal from "./PreviewModal.jsx";
import { staffDateTime } from "../lib/staffDates.js";

const driveDiagnosticLabels = Object.freeze({
  oauth_refresh_expired_or_revoked: "OAuth refresh access expired or was revoked",
  oauth_client_credentials_invalid: "OAuth client credentials were rejected",
  oauth_scope_insufficient: "OAuth permission scope is insufficient",
  drive_api_disabled: "Google Drive API is disabled for the OAuth project",
  drive_folder_inaccessible: "The configured Drive folder is inaccessible",
  drive_access_token_rejected: "The current Drive access token was rejected",
  google_oauth_unavailable: "Google OAuth is temporarily unavailable",
  google_oauth_rejected: "Google OAuth rejected the connection",
  google_oauth_network_failure: "Google OAuth could not be reached",
  drive_network_failure: "Google Drive could not be reached",
  drive_provider_rejected: "Google Drive rejected the request",
  drive_provider_unavailable: "Google Drive is temporarily unavailable",
});

// Authenticated API transport, even when the API and portal use different origins.
export function AssetThumbnail({ api, id, configured, drive = false, logo = false, crop = null, revision = 0 }) {
  const host = useRef(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!configured || !host.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "160px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [configured]);
  useEffect(() => {
    if (!configured || !visible) return;
    let current = true, objectUrl;
    const path = drive
      ? `/api/agent/media/drive/${id}/preview`
      : `/api/agent/media/${id}/preview`;
    api.get(path, { responseMode: "blob" }).then(blob => {
      if (!current || !(blob instanceof Blob) || blob.type !== "image/webp" || blob.size > 10 * 1024 * 1024) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }).catch(() => {});
    return () => { current = false; if (objectUrl) URL.revokeObjectURL(objectUrl); setSrc(""); };
  }, [api, id, configured, drive, visible, revision]);
  return <span ref={host} className={`twe-asset-image${drive ? " twe-drive-image" : ""}${logo ? " twe-asset-image--logo" : ""}`}>{!src && <NavigationIcon name="media"/>}{src && <img src={src} alt="" style={crop ? { clipPath: `inset(${crop.top}% ${crop.right}% ${crop.bottom}% ${crop.left}%)`, transform: `rotate(${crop.rotation}deg)` } : undefined} onError={() => setSrc("")}/>}</span>;
}

// Shared by the media library page and every image picker.
export default function MediaLibrary({ api, session, onSelect, logoMode = false, assetKind = logoMode ? "brand" : "photo", initialMediaId, initialMediaTitle, modalTitle, onClose, onSelectMany, maximumSelection = 1, usedIds = [] }) {
  const { pushToast } = useToast();
  const [items, setItems] = useState([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [driveSearch, setDriveSearch] = useState("");
  const [layout, setLayout] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches ? "list" : "grid");
  const canWrite = session.user.permissions?.includes("media.write") === true;
  const canViewDimensions = session.user.role === "platform_admin";
  // Many: images are returned in the order they were chosen, up to the space left.
  const manyMode = typeof onSelectMany === "function" && typeof onClose === "function";
  const pickerMode = manyMode || typeof onSelect === "function";
  const modalMode = typeof onClose === "function";
  const [selectedId, setSelectedId] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const modalLibraryPane = useRef(null);
  const modalPane = useRef(null);
  const modalReturnFocus = useRef(null);
  const [configured, setConfigured] = useState(false);
  const [driveConfigured, setDriveConfigured] = useState(false);
  const [sync, setSync] = useState(null);
  const [driveItems, setDriveItems] = useState([]);
  const [driveFolders, setDriveFolders] = useState([]);
  const [drivePath, setDrivePath] = useState([]);
  const [driveSelection, setDriveSelection] = useState([]);
  const [driveAlt, setDriveAlt] = useState({});
  const [driveFailures, setDriveFailures] = useState({});
  const [driveNext, setDriveNext] = useState("");
  const [driveLoaded, setDriveLoaded] = useState(false);
  const [state, setState] = useState({ loading: true, error: "", message: "" });
  const [uploadStage, setUploadStage] = useState("");
  const [uploadProgress, setUploadProgress] = useState(null);
  const [driveStage, setDriveStage] = useState("");
  const [driveProgress, setDriveProgress] = useState(null);
  const [driveDiagnostic, setDriveDiagnostic] = useState(null);
  const [previewBusy, setPreviewBusy] = useState("");
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [replacement, setReplacement] = useState("");
  const [preview, setPreview] = useState(null);
  const previewTrigger = useRef(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [logoResult, setLogoResult] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [crop, setCrop] = useState({ left: 0, top: 0, right: 0, bottom: 0, rotation: 0, width: "", removeBackground: false });
  const [assetBusy, setAssetBusy] = useState(false);
  const form = useRef(null);
  const notice = useRef(null);
  const openedSearchAsset = useRef(null);
  const selectedAsset = items.find(item => item.id === selectedId);
  const modalBusy = Boolean(uploadStage || driveStage || assetBusy || archiveBusy);
  const selectedAssets = selectedIds.map(id => items.find(item => item.id === id)).filter(Boolean);
  const isSelected = item => manyMode ? selectedIds.includes(item.id) : modalMode && selectedId === item.id;
  const isUsed = item => manyMode && usedIds.includes(item.id);
  const selectionFull = manyMode && selectedIds.length >= maximumSelection;
  const chooseAsset = item => manyMode ? setSelectedIds(current => current.includes(item.id) ? current.filter(id => id !== item.id) : current.length < maximumSelection ? [...current, item.id] : current) : modalMode ? setSelectedId(item.id) : onSelect?.(item);
  const subviewOpen = Boolean(editTarget || archiveTarget);
  useEffect(() => {
    if (!modalMode) return;
    if (subviewOpen) {
      modalReturnFocus.current = document.activeElement;
      modalPane.current?.focus({ preventScroll: true });
    } else if (modalReturnFocus.current) {
      const returnTarget = modalReturnFocus.current.isConnected
        ? modalReturnFocus.current
        : modalLibraryPane.current;
      returnTarget?.focus({ preventScroll: true });
      modalReturnFocus.current = null;
    }
  }, [modalMode, subviewOpen]);
  const load = useCallback(async () => {
    const result = await api.get(`/api/agent/media?kind=${assetKind}`, { responseMode: "data" });
    if (!Array.isArray(result?.items) || typeof result.configured !== "boolean")
      throw new Error("The media response was incomplete.");
    setItems(result.items);
    setConfigured(result.configured);
    setDriveConfigured(result.driveConfigured === true);
    setSync(result.driveSync || null);
  }, [api, assetKind]);
  useEffect(() => {
    let active = true;
    load()
      .then(() => {
        if (active) setState({ loading: false, error: "", message: "" });
      })
      .catch((error) => {
        if (active)
          setState({ loading: false, error: error.message, message: "" });
      });
    return () => {
      active = false;
    };
  }, [load]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  useEffect(() => {
    if (state.error) notice.current?.focus();
  }, [state.error]);

  async function upload(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    let file = fields.get("image");
    if (!(file instanceof File) || !file.size || !isImageFile(file)) {
      setState({ loading: false, error: "Choose a JPEG, PNG, WebP or HEIC photo.", message: "" });
      return;
    }
    // Phone photos, large photos and other formats are converted here, so any photo can be used.
    if (needsPreparation(file)) {
      setUploadProgress(null);
      setUploadStage(isPhonePhoto(file) ? "converting" : "preparing");
      setState({ loading: false, error: "", message: "" });
      try {
        file = await prepareImage(file, { keepTransparency: assetKind === "brand" });
      } catch (error) {
        setUploadStage("");
        setState({ loading: false, error: imageProblem(error), message: "" });
        return;
      }
    }
    setUploadProgress(null);
    setUploadStage("uploading");
    setState({ loading: false, error: "", message: "" });
    try {
      const path = assetKind === "brand"
        ? "/api/agent/media/logo/upload"
        : replacement
        ? `/api/agent/media/${replacement}/replace`
        : "/api/agent/media/upload";
      const saved = await api.upload(path, {
        body: file,
        headers: {
          "Content-Type": file.type,
          "X-CSRF-Token": session.csrfToken,
          "X-Media-Alt": encodeURIComponent(String(fields.get("alt")).trim()),
        },
        onProgress: value => {
          setUploadProgress(value);
          if (value >= 100) setUploadStage("processing");
        },
      });
      form.current.reset();
      setReplacement("");
      if (assetKind === "brand") setLogoResult(saved);
      // A successful mutation is not retried if refreshing the list fails.
      try {
        await load();
      } catch {
        setState({
          loading: false,
          error:
            "Image saved, but the list could not refresh. Reload the library; do not upload again.",
          message: "",
        });
        return;
      }
      // A photo uploaded from a picker is selected straight away.
      const pickedUpload = pickerMode && assetKind === "photo" && saved?.id ? saved : null;
      if (pickedUpload) {
        if (manyMode) setSelectedIds(current => current.includes(pickedUpload.id) || current.length >= maximumSelection ? current : [...current, pickedUpload.id]);
        else if (modalMode) setSelectedId(pickedUpload.id);
        else onSelect?.(pickedUpload);
      }
      pushToast({ tone: logoMode && saved.background === "processed_copy_unavailable" ? "warning" : "success", title: logoMode ? "Logo saved" : pickedUpload ? "Image uploaded" : "Image saved", message: logoMode
          ? saved.processed
            ? "Logo saved privately. Compare the original and transparent versions, then choose one."
            : saved.background === "already_transparent"
              ? "Logo saved privately. It already has transparency, so no additional version was created."
              : saved.background === "processed_copy_unavailable"
                ? "The original logo was saved, but a transparent copy could not be stored. You can still use the original."
                : "Logo saved privately. Its background was not uniform enough to remove safely, so the original was preserved."
          : pickedUpload
            ? manyMode && !selectedIds.includes(pickedUpload.id) && selectedIds.length >= maximumSelection ? "Saved to the library. Remove a selected image to use it here." : "Selected for this draft."
            : "Image saved privately. Select it in a content draft; existing revisions are unchanged.",
      });
    } catch (error) {
      pushToast({ tone: "error", title: "Image could not be saved", message: error.message });
    } finally {
      setUploadStage("");
    }
  }
  async function browseDrive(append = false, path = drivePath) {
    setDriveStage("browsing");
    setDriveDiagnostic(null);
    setState({ loading: false, error: "", message: "" });
    try {
      const token = append ? driveNext : "";
      const params = new URLSearchParams();
      if (token) params.set("pageToken", token);
      if (path.length) params.set("folderId", path.at(-1).id);
      const result = await api.get(
        "/api/agent/media/drive" + (params.size ? "?" + params.toString() : ""),
        { responseMode: "data" },
      );
      if (!result.configured || !Array.isArray(result.items))
        throw new Error(
          "Google Drive import is not configured. Ask Faako to check the TWE media account and folder.",
        );
      setDriveItems((current) =>
        append
          ? [
              ...new Map(
                [...current, ...result.items].map((item) => [item.id, item]),
              ).values(),
            ]
          : result.items,
      );
      setDriveFolders((current) => append
        ? [...new Map([...current, ...(result.folders || [])].map((folder) => [folder.id, folder])).values()]
        : result.folders || []);
      setDrivePath(path);
      setDriveNext(result.nextPageToken || "");
      setDriveLoaded(true);
      setDriveDiagnostic(null);
      if (!append) {
        setDriveSelection([]);
        setDriveAlt({});
        setDriveFailures({});
        setDriveSearch("");
      }
      if (result.incomplete) pushToast({ tone: "warning", title: "Incomplete Drive listing", message: "Drive returned an incomplete listing. Refresh before relying on missing files. Nothing was imported, deleted or published." });
    } catch (error) {
      const technical = error?.details?.technicalDetails;
      if (session.user.role === "platform_admin" && technical?.provider === "google_drive" && driveDiagnosticLabels[technical.reason]) {
        setDriveDiagnostic({
          message: driveDiagnosticLabels[technical.reason],
          reason: technical.reason,
          requestId: error.requestId || "",
        });
      }
      setState({ loading: false, error: error.message, message: "" });
    } finally {
      setDriveStage("");
    }
  }
  // The server can't decode HEIC/HEIF, so this browser converts the Drive
  // original to JPEG and the API checks it against the original before saving.
  // The library keeps at most 1920 px wide; 2560 px still gives that in portrait
  // and keeps the upload small enough for a phone on mobile data.
  const DRIVE_CONVERSION_EDGE = 2560;
  async function importConvertedDrive(item, alt, onConverted) {
    const unreadable = "This Drive photo couldn't be read. Refresh the folder and retry.";
    const source = await api.get(`/api/agent/media/drive/${encodeURIComponent(item.id)}/source`, { responseMode: "blob" });
    if (!(source instanceof Blob) || !source.size || source.size > MAX_UPLOAD_BYTES) throw new Error(unreadable);
    let file;
    try {
      file = await prepareImage(new File([source], item.name, { type: item.mimeType }), { maxEdge: DRIVE_CONVERSION_EDGE });
    } catch (error) {
      throw new Error(error?.message === "unreadable" ? unreadable : imageProblem(error));
    }
    onConverted();
    return api.upload(`/api/agent/media/drive/${encodeURIComponent(item.id)}/import-converted?version=${encodeURIComponent(item.version)}`, {
      body: file,
      headers: {
        "Content-Type": file.type,
        "X-CSRF-Token": session.csrfToken,
        "X-Media-Alt": encodeURIComponent(alt),
      },
    });
  }
  async function importDrive(event) {
    event.preventDefault();
    const selected = driveItems.filter(item => driveSelection.includes(item.id) && !item.archived);
    if (!selected.length || !canWrite || selected.some(item => !String(driveAlt[item.id] || "").trim())) return;
    setDriveStage("importing");
    setDriveProgress({ total: selected.length, completed: 0, current: "", statuses: {} });
    setState({ loading: false, error: "", message: "" });
    try {
      const results = [];
      for (const item of selected) {
        const converting = item.conversion === "browser";
        const setStatus = status => setDriveProgress(current => ({ ...current, current: item.id, statuses: { ...current.statuses, [item.id]: status } }));
        setStatus(converting ? "converting" : "importing");
        try {
          const alt = String(driveAlt[item.id]).trim();
          // An imported HEIC revision is not downloaded and converted again.
          const imported = converting
            ? item.importedId ? { id: item.importedId, unchanged: true } : await importConvertedDrive(item, alt, () => setStatus("importing"))
            : await api.post("/api/agent/media/drive/import", {
              responseMode: "data",
              headers: { "X-CSRF-Token": session.csrfToken },
              json: { fileId: item.id, version: item.version, alt },
            });
          results.push({ fileId: item.id, status: imported.unchanged ? "unchanged" : "imported", ...imported });
          setDriveProgress(current => ({ ...current, completed: current.completed + 1, statuses: { ...current.statuses, [item.id]: imported.unchanged ? "already available" : "imported" } }));
        } catch (error) {
          results.push({ fileId: item.id, status: "failed", message: error.message || "This image could not be imported. Refresh the folder and retry." });
          setDriveProgress(current => ({ ...current, completed: current.completed + 1, statuses: { ...current.statuses, [item.id]: "failed" } }));
        }
      }
      const byId = new Map(results.map(value => [value.fileId, value]));
      setDriveItems((current) =>
        current.map(value => byId.get(value.id)?.id ? { ...value, importedId: byId.get(value.id).id } : value),
      );
      const failed = results.filter(value => value.status === "failed");
      setDriveSelection(failed.map(value => value.fileId));
      setDriveAlt(current => Object.fromEntries(failed.map(value => [value.fileId, current[value.fileId] || ""])));
      setDriveFailures(Object.fromEntries(failed.map(value => [
        value.fileId,
        value.message || "This image could not be imported. Refresh the folder and retry.",
      ])));
      try {
        await load();
      } catch {
        setState({
          loading: false,
          error:
            "Image imported, but the library could not refresh. Reload the library; do not import again.",
          message: "",
        });
        return;
      }
      pushToast({ tone: failed.length ? "warning" : "success", title: failed.length ? "Some images could not be imported" : "Drive import complete", message: `${results.length - failed.length} of ${results.length} selected image${results.length === 1 ? "" : "s"} imported or already available. The live website has not changed.`,
      });
    } catch (error) {
      pushToast({ tone: "error", title: "Drive import unsuccessful", message: error.message });
    } finally {
      setDriveStage("");
      setDriveProgress(null);
    }
  }
  const showPreview = useCallback(async (item) => {
    previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPreviewBusy(item.id);
    setState({ loading: false, error: "", message: "" });
    try {
      const blob = await api.get(`/api/agent/media/${item.id}/preview`, {
        responseMode: "blob",
      });
      if (blob.type !== "image/webp")
        throw new Error("The image preview was invalid.");
      setPreview({
        url: URL.createObjectURL(blob),
        alt: item.alt_text,
        width: item.width,
        height: item.height,
      });
    } catch (error) {
      pushToast({ tone: "error", title: "Image preview unavailable", message: error.message });
    } finally {
      setPreviewBusy("");
    }
  }, [api, pushToast]);
  useEffect(() => {
    if (!initialMediaId || !configured || state.loading || openedSearchAsset.current === initialMediaId) return;
    openedSearchAsset.current = initialMediaId;
    const item = items.find(asset => asset.id === initialMediaId) || { id: initialMediaId, alt_text: initialMediaTitle || "Selected image" };
    void showPreview(item);
  }, [initialMediaId, initialMediaTitle, configured, state.loading, items, showPreview]);
  async function classify(item, kind) {
    setAssetBusy(true);
    try {
      await api.post(`/api/agent/media/${item.id}/classify`, { responseMode: "data", json: { kind }, headers: { "X-CSRF-Token": session.csrfToken } });
      setItems(current => current.filter(asset => asset.id !== item.id));
      pushToast({ tone: "success", title: kind === "brand" ? "Moved to Brand & Assets" : "Moved to Media Library" });
    } catch (error) { pushToast({ tone: "error", title: "Asset could not be moved", message: error.message }); }
    finally { setAssetBusy(false); }
  }
  function openEdit(item) {
    setCrop({ left: 0, top: 0, right: 0, bottom: 0, rotation: 0, width: "", removeBackground: false });
    setEditTarget(item);
  }
  async function saveEdit() {
    if (!editTarget || assetBusy || crop.left + crop.right >= 100 || crop.top + crop.bottom >= 100) return;
    setAssetBusy(true);
    try {
      const { width, ...settings } = crop;
      const saved = await api.post(`/api/agent/media/${editTarget.id}/edit-brand`, { responseMode: "data", json: { ...settings, ...(width ? { width: Number(width) } : {}) }, headers: { "X-CSRF-Token": session.csrfToken } });
      setItems(current => current.map(item => item.id === saved.id ? { ...item, ...saved, previewRevision: (item.previewRevision || 0) + 1 } : item));
      setEditTarget(null);
      pushToast({ tone: "success", title: "Brand asset updated" });
    } catch (error) { pushToast({ tone: "error", title: "Asset could not be edited", message: error.message }); }
    finally { setAssetBusy(false); }
  }
  async function archive(item) {
    setArchiveBusy(true);
    setState({ loading: false, error: "", message: "" });
    try {
      await api.post(`/api/agent/media/${item.id}/archive`, {
        responseMode: "data",
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setItems((current) => current.filter((value) => value.id !== item.id));
      setPreview(null);
      pushToast({ tone: "success", title: "Image archived", message: "Stored files were retained; nothing was permanently deleted." });
    } catch (error) {
      pushToast({ tone: "error", title: "Image could not be archived", message: error.message });
    } finally {
      setArchiveBusy(false);
    }
  }

  const libraryContent = (
    <section
      className="content-editor media-workspace"
      aria-labelledby="media-heading"
    >
      <h2 id="media-heading" className={modalMode ? "twe-media-picker-heading" : undefined}>{assetKind === "brand" ? onSelect ? "Choose brand asset" : "Brand library" : onSelect ? "Choose image" : "Media library"}</h2>
      <div ref={notice} tabIndex={-1}>
        {state.error && (
          <InlineNotice
            tone="danger"
            title="Media request unsuccessful"
            message={state.error}
          />
        )}
        {driveDiagnostic && <details className="twe-admin-disclosure">
          <summary>Technical details</summary>
          <div className="twe-admin-disclosure-body">
            <p>{driveDiagnostic.message}</p>
            <dl>
              <div><dt>Reason</dt><dd><code>{driveDiagnostic.reason}</code></dd></div>
              {driveDiagnostic.requestId && <div><dt>Request</dt><dd><code>{driveDiagnostic.requestId}</code></dd></div>}
            </dl>
          </div>
        </details>}
      </div>
      {state.loading ? (
        <AnimatedLoadingState layout="cards" count={8}
          title="Loading media"
        />
      ) : null}
      {!state.loading && !configured && (
        <InlineNotice
          tone="warning"
          title="Media uploads are unavailable"
          message="Photo storage is not connected for this workspace. Ask Faako for help; your existing content is unchanged."
        />
      )}
      {assetKind === "photo" && !pickerMode && canWrite && <section
        className="workspace-panel twe-drive-browser"
        aria-labelledby="drive-media-heading"
      >
        <div className="twe-media-toolbar">
          <h3 id="drive-media-heading">Google Drive</h3>
        {!driveConfigured && !state.loading && (
          <p>
            Drive import is unavailable. {configured ? "You can upload a JPG, PNG or WebP directly." : "Private image storage must be connected first."}
          </p>
        )}
        <Button
          type="button"
          disabled={Boolean(driveStage) || !driveConfigured}
          onClick={() => browseDrive(false)}
        >
          Refresh Drive folder
        </Button>
        </div>
        {driveStage && <div className="twe-drive-operation" role="status">
          {driveStage === "browsing" && <span className="twe-action-spinner" aria-hidden="true"/>}
          {driveStage === "importing" ? "Importing selected images. HEIC photos are converted to JPEG first. The library remains available." : "Reading the selected Drive folder…"}
          {driveStage === "importing" && driveProgress && <>
            <progress aria-label="Drive import progress" max={driveProgress.total} value={driveProgress.completed}>{driveProgress.completed} of {driveProgress.total}</progress>
            <strong>{driveProgress.completed} of {driveProgress.total}</strong>
          </>}
        </div>}
        {sync && <div className="twe-drive-sync-status" role="status">
          <span>{sync.enabled ? "Automatic sync enabled" : "Manual import"}</span>
          {sync.enabled && <span>{sync.running ? "Syncing" : sync.lastError ? "Sync needs attention" : sync.lastScanAt ? "Last scan " + staffDateTime(sync.lastScanAt) : "Waiting for first scan"}</span>}
          {sync.enabled && sync.notEligible > 0 && <span>{sync.notEligible} image{sync.notEligible === 1 ? "" : "s"} need review</span>}
          {sync.enabled && <Button type="button" variant="ghost" disabled={Boolean(driveStage)} onClick={() => load().catch(() => setState({ loading: false, error: "Library could not refresh.", message: "" }))}>Refresh library</Button>}
        </div>}
        {driveLoaded && drivePath.length > 0 && (
          <div className="editor-actions">
            <Button type="button" disabled={Boolean(driveStage)} onClick={() => browseDrive(false, [])}>Drive root</Button>
            <Button type="button" disabled={Boolean(driveStage)} onClick={() => browseDrive(false, drivePath.slice(0, -1))}>Back</Button>
            <span>{drivePath.map((folder) => folder.name).join(" / ")}</span>
          </div>
        )}
        {driveLoaded && driveFolders.length > 0 && (
          <div className="twe-drive-folders" aria-label="Drive subfolders">
            {driveFolders.map((folder) => (
              <button className="twe-drive-folder" key={folder.id} type="button" disabled={Boolean(driveStage)}
                onClick={() => browseDrive(false, [...drivePath, folder])}><NavigationIcon name="content"/><span>{folder.name}</span><NavigationIcon name="arrow"/></button>
            ))}
          </div>
        )}
        {driveLoaded && driveItems.length > 0 && (
          <form onSubmit={importDrive}>
            <fieldset disabled={Boolean(driveStage) || !driveConfigured}>
              <legend>Import from the approved folder</legend>
              <TextField label="Search this folder" value={driveSearch} onChange={event => setDriveSearch(event.target.value)}/>
              <div className="twe-drive-files" role="group" aria-label="Drive images">
                {driveItems.filter(item => item.name.toLowerCase().includes(driveSearch.trim().toLowerCase())).map(item => (
                  <button type="button" className="twe-drive-file" key={item.id}
                    aria-pressed={driveSelection.includes(item.id)} disabled={Boolean(driveStage) || item.archived || item.eligible === false}
                    onClick={() => {
                      setDriveSelection(current => current.includes(item.id) ? current.filter(id => id !== item.id) : current.length < 10 ? [...current, item.id] : current);
                      setDriveFailures(current => {
                        const next = { ...current };
                        delete next[item.id];
                        return next;
                      });
                    }}>
                    {/* The server can't draw a HEIC preview; the photo icon stands in. */}
                    <AssetThumbnail api={api} id={item.id} configured={driveConfigured && item.conversion !== "browser"} drive/>
                    <span className="twe-drive-file-copy"><strong title={item.name}>{item.name}</strong><small>{item.eligible === false ? item.reason : item.archived ? "Archived revision" : item.importedId ? "Imported" : item.conversion === "browser" ? "HEIC photo · converted to JPEG on import" : item.syncEligible === false ? "Needs alternative text" : "Not imported"}</small></span>
                    <NavigationIcon name={driveSelection.includes(item.id) ? "check" : "arrow"}/>
                  </button>
                ))}
              </div>
              {driveSearch && !driveItems.some(item => item.name.toLowerCase().includes(driveSearch.trim().toLowerCase())) && <p>No matching images on this page.</p>}
              {driveSelection.length > 0 && <div className="twe-drive-selection-bar">
              <strong>{driveSelection.length} selected</strong>
              <div className="twe-drive-selection-fields">
                {driveSelection.map(id => {
                  const item = driveItems.find(value => value.id === id);
                  return <div className="twe-drive-selection-field" key={id}>
                    <TextField label={`Alternative text · ${item?.name || "Selected image"}`}
                      maxLength={500} required value={driveAlt[id] || ""}
                      onChange={event => {
                        setDriveAlt(current => ({ ...current, [id]: event.target.value }));
                        setDriveFailures(current => {
                          const next = { ...current };
                          delete next[id];
                          return next;
                        });
                      }}/>
                    {driveFailures[id] && <small className="twe-drive-import-error" role="alert">{driveFailures[id]}</small>}
                    {driveStage === "importing" && driveProgress?.statuses[id] && <small className={`twe-drive-item-progress is-${driveProgress.statuses[id].replaceAll(" ", "-")}`} role="status">
                      {driveProgress.statuses[id] === "converting" ? "Converting to JPEG…" : driveProgress.statuses[id] === "importing" ? "Importing…" : driveProgress.statuses[id] === "failed" ? "Import failed" : driveProgress.statuses[id] === "already available" ? "Already available" : "Imported"}
                    </small>}
                  </div>;
                })}
              </div>
              <p>
                JPG, PNG, WebP or HEIC · Maximum 8 MiB. HEIC photos are converted to JPEG in this browser before import. Use only photos you have permission to publish.
              </p>
              <Button
                type="submit"
                disabled={Boolean(driveStage) || driveSelection.some(id => !String(driveAlt[id] || "").trim())}
              >
                Import {driveSelection.length} selected image{driveSelection.length === 1 ? "" : "s"}
              </Button>
              </div>}
            </fieldset>
          </form>
        )}
        {driveLoaded && !driveItems.length && !driveFolders.length && !driveNext && (
          <p>No supported images or subfolders found.</p>
        )}
        {driveNext && (
          <Button
            type="button"
            disabled={Boolean(driveStage)}
            onClick={() => browseDrive(true)}
          >
            Load more
          </Button>
        )}
      </section>}
      {canWrite && <form data-tour="media-upload" ref={form} onSubmit={upload}>
        <fieldset disabled={Boolean(uploadStage) || !configured} aria-busy={Boolean(uploadStage) || undefined}>
          <legend>
            {logoMode
              ? "Upload and prepare logo"
              : replacement
              ? "Upload replacement as a new asset"
              : pickerMode
              ? "Upload from device"
              : "Upload a TWE image"}
          </legend>
          <FileUpload label="Image" name="image" accept={imageAccept()} required/>
          <TextField
            label="Alternative text"
            name="alt"
            maxLength={500}
            required
          />
          <p>
            JPG, PNG, WebP or HEIC · Maximum 8 MiB. Do not upload identity documents.
          </p>
          {uploadStage && <div className="twe-media-upload-progress" role="status" aria-live="polite">
            {uploadStage === "uploading" ? <>
              <span>Uploading image</span>
              <progress aria-label="Image transfer progress" max="100" value={uploadProgress ?? undefined}>{uploadProgress == null ? "Uploading" : `${uploadProgress}%`}</progress>
              {uploadProgress != null && <strong>{uploadProgress}%</strong>}
            </> : <><span className="twe-action-spinner" aria-hidden="true"/><span>{uploadStage === "converting" ? "Converting phone photo…" : uploadStage === "preparing" ? "Resizing photo…" : "Processing and storing image…"}</span></>}
          </div>}
          <Button type="submit" disabled={Boolean(uploadStage)}>
            {logoMode ? "Prepare logo" : replacement ? "Save replacement" : "Upload image"}
          </Button>
          {replacement && (
            <Button type="button" onClick={() => setReplacement("")}>
              Cancel replacement
            </Button>
          )}
        </fieldset>
      </form>}
      {assetKind === "brand" && pickerMode && logoResult?.original && <section className="twe-logo-comparison" aria-labelledby="logo-comparison-heading">
        <div>
          <h3 id="logo-comparison-heading">Choose the logo version</h3>
          <p>The original is always retained. A transparent copy is offered only when the outer background can be removed safely.</p>
        </div>
        <div className="twe-logo-comparison__options">
          <article>
            <AssetThumbnail api={api} id={logoResult.original.id} configured={configured} logo/>
            <strong>Original</strong>
            <span>Background unchanged</span>
            <Button type="button" onClick={() => chooseAsset(logoResult.original)}>Use original</Button>
          </article>
          {logoResult.processed && <article>
            <AssetThumbnail api={api} id={logoResult.processed.id} configured={configured} logo/>
            <strong>Transparent</strong>
            <span>Uniform outer background removed</span>
            <Button type="button" onClick={() => chooseAsset(logoResult.processed)}>Use transparent</Button>
          </article>}
        </div>
      </section>}
      <div className="twe-media-toolbar">
        <h3>{pickerMode ? "Choose from the library" : "Active library"} <span className="library-count">{items.length}</span></h3>
        <div className="twe-media-view-options" role="group" aria-label="Library view">
          <Button type="button" icon="grid" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}>Grid</Button>
          <Button type="button" icon="list" aria-pressed={layout === "list"} onClick={() => setLayout("list")}>List</Button>
        </div>
      </div>
      <TextField label="Search library" value={librarySearch} onChange={event => setLibrarySearch(event.target.value)} />
      <ul className={`media-list twe-asset-list twe-asset-list--${layout}`}>
        {items.filter(item => (item.alt_text || "").toLowerCase().includes(librarySearch.trim().toLowerCase())).map((item) => (
          <li key={item.id}>
            <button type="button" className="twe-asset-primary" disabled={previewBusy === item.id || (!pickerMode && !configured) || (modalMode && modalBusy) || isUsed(item) || (selectionFull && !isSelected(item))} aria-busy={previewBusy === item.id || undefined}
              aria-pressed={modalMode && pickerMode ? isSelected(item) : undefined}
              aria-label={isUsed(item) ? `${item.alt_text}, already added` : pickerMode ? `${modalMode ? "Select" : "Use"} ${item.alt_text}` : `Preview ${item.alt_text}`}
              onClick={() => pickerMode ? chooseAsset(item) : showPreview(item)}>
              <AssetThumbnail key={item.id} api={api} id={item.id} configured={configured} logo={assetKind === "brand"} revision={item.previewRevision || 0}/>
              <span className="twe-asset-copy"><strong title={item.alt_text}>{item.alt_text}</strong>{canViewDimensions && item.width && item.height ? <small>{item.width} × {item.height}px</small> : null}{isUsed(item) && <small>Already added</small>}</span>
              {previewBusy === item.id ? <span className="twe-action-spinner" aria-hidden="true"/> : <NavigationIcon name={isSelected(item) || isUsed(item) ? "check" : manyMode ? "plus" : "arrow"}/>}
            </button>
            {(!pickerMode || assetKind === "brand") && canWrite && <details className="twe-asset-actions">
              <summary><span>More actions</span><NavigationIcon name="arrow"/></summary>
              <div className="editor-actions twe-asset-short-actions">
              {canWrite && <>
              {assetKind === "brand" && <Button type="button" icon={null} aria-label={`Edit ${item.alt_text}`} disabled={assetBusy} onClick={() => openEdit(item)}>Edit</Button>}
              <Button type="button" icon={null} title={assetKind === "brand" ? "Move to photos" : "Move to Brand & Assets"} aria-label={`Move ${item.alt_text} to ${assetKind === "brand" ? "photos" : "Brand & Assets"}`} disabled={assetBusy} onClick={() => classify(item, assetKind === "brand" ? "photo" : "brand")}>Move</Button>
              {assetKind === "photo" && !pickerMode && <Button
                type="button"
                icon={null}
                aria-label={`Replace ${item.alt_text}`}
                disabled={archiveBusy || !configured}
                onClick={() => {
                  setReplacement(item.id);
                  form.current?.querySelector("input")?.focus();
                }}
              >
                Replace
              </Button>}
              <Button
                type="button"
                icon={null}
                aria-label={`Archive ${item.alt_text}`}
                disabled={archiveBusy}
                onClick={() => setArchiveTarget(item)}
              >
                Archive
              </Button>
              </>}
              </div>
            </details>}
          </li>
        ))}
      </ul>
      {librarySearch && !items.some(item => (item.alt_text || "").toLowerCase().includes(librarySearch.trim().toLowerCase())) && <p>No matching images.</p>}
      {!state.loading && !state.error && !items.length && (
        <div className="workspace-empty">
          <h4>Your library is empty</h4>
          <p>
            {assetKind === "brand" ? "Upload a brand asset or move an existing asset from the photo library." : "Import from Drive or upload a photo."}
          </p>
        </div>
      )}
      <PreviewModal open={Boolean(preview)} title="Image preview" description={preview?.alt || "Selected media asset"} onClose={() => setPreview(null)} returnFocusRef={previewTrigger}>
        {preview && <figure className="twe-media-preview-figure">
          <img
            className="media-preview"
            src={preview.url}
            alt={preview.alt}
            width={preview.width}
            height={preview.height}
          />
          <figcaption>{preview.alt || "Media asset"}</figcaption>
        </figure>}
      </PreviewModal>
    </section>
  );

  const editContent = editTarget && <>
        <div className="twe-brand-edit-preview">
          <AssetThumbnail api={api} id={editTarget.id} configured={configured} logo crop={crop}/>
        </div>
        <div className="brand-appearance__fonts">
          {["left", "top", "right", "bottom"].map(edge => <TextField key={edge} label={`Crop ${edge} (%)`} type="number" min="0" max="99" step="1" value={crop[edge]} disabled={assetBusy} onChange={event => setCrop(old => ({ ...old, [edge]: Math.max(0, Math.min(99, Number(event.target.value))) }))}/>)}
          <TextField label="Output width (px, optional)" type="number" min="1" max="1920" value={crop.width} disabled={assetBusy} onChange={event => setCrop(old => ({ ...old, width: event.target.value }))}/>
          <Button className="twe-brand-edit-rotate" type="button" disabled={assetBusy} onClick={() => setCrop(old => ({ ...old, rotation: (old.rotation + 90) % 360 }))}>Rotate {crop.rotation}°</Button>
          <Checkbox label="Remove uniform background" checked={crop.removeBackground} disabled={assetBusy} onChange={event => setCrop(old => ({ ...old, removeBackground: event.target.checked }))}/>
        </div>
        <div className="editor-actions twe-brand-edit-actions">
          <Button type="button" icon={null} disabled={assetBusy} onClick={() => setEditTarget(null)}>Cancel</Button>
          <Button type="button" variant="primary" loading={assetBusy} loadingLabel="Saving…" disabled={assetBusy || crop.left + crop.right >= 100 || crop.top + crop.bottom >= 100 || (crop.width !== "" && (Number(crop.width) < 1 || Number(crop.width) > 1920))} onClick={saveEdit}>Save</Button>
        </div>
  </>;

  if (modalMode) return (
    <ERPModal open title={editTarget ? "Edit brand asset" : archiveTarget ? "Archive this image?" : modalTitle || "Media library"}
      className="twe-media-picker-modal" size="xl"
      onClose={() => { if (modalBusy) return; if (editTarget) setEditTarget(null); else if (archiveTarget) setArchiveTarget(null); else onClose(); }}
      closeDisabled={modalBusy}
      footer={!subviewOpen && <><Button type="button" icon={null} disabled={modalBusy} onClick={onClose}>{pickerMode ? "Cancel" : "Close"}</Button>{manyMode && <><span className="twe-media-picker-count" role="status">{selectedAssets.length} of {maximumSelection} selected</span><Button type="button" variant="primary" icon="check" disabled={!selectedAssets.length || modalBusy} onClick={() => onSelectMany(selectedAssets)}>{selectedAssets.length > 1 ? `Add ${selectedAssets.length} photos` : "Add photo"}</Button></>}{pickerMode && !manyMode && <Button type="button" variant="primary" icon="check" disabled={!selectedAsset || modalBusy} onClick={() => selectedAsset && onSelect(selectedAsset)}>{assetKind === "brand" ? "Use selected asset" : "Use selected image"}</Button>}</>}
    >
      <div ref={modalLibraryPane} tabIndex={-1} hidden={subviewOpen} className="twe-media-picker-library">{libraryContent}</div>
      {subviewOpen && <div ref={modalPane} tabIndex={-1} className="twe-media-picker-subview">
        {editContent}
        {archiveTarget && <><p>Images referenced by content history cannot be archived. Stored files are retained; nothing is permanently deleted.</p>
          <div className="editor-actions"><Button type="button" icon={null} disabled={archiveBusy} onClick={() => setArchiveTarget(null)}>Cancel</Button>
          <Button type="button" variant="danger" icon={null} loading={archiveBusy} loadingLabel="Archiving…" onClick={async () => { await archive(archiveTarget); setArchiveTarget(null); }}>Archive image</Button></div></>}
      </div>}
    </ERPModal>
  );

  return <>{libraryContent}
    {editTarget && <ERPModal open={Boolean(editTarget)} title="Edit brand asset" onClose={() => !assetBusy && setEditTarget(null)} closeDisabled={assetBusy}>{editContent}</ERPModal>}
      <ERPConfirmDialog open={Boolean(archiveTarget)} title="Archive this image?" message="Images referenced by content history cannot be archived. Stored files are retained; nothing is permanently deleted." confirmLabel="Archive image" loading={archiveBusy}
        onCancel={() => setArchiveTarget(null)} onConfirm={async () => { const item = archiveTarget; setArchiveTarget(null); await archive(item); }} />
  </>;
}
