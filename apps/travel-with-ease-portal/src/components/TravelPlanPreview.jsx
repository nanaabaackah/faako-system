import { useEffect, useState } from "react";
import { AnimatedLoadingState, InlineNotice } from "@faako/ui";
import { TravelDocumentView } from "@faako/ui/travel-document";
import "@faako/ui/travel-document.css";

// Staff preview of the working draft. The API applies the exact projection a
// client receives (hidden sections, staff-only notes and booking references
// are removed), and the same shared view renders it, so staff see what the
// client will see. Photos use the permissioned staff media route instead of
// the client's capability-protected image route.
function StaffPhoto({ photo, mediaId, priority }) {
  // Same fallback as the client page when an image cannot be loaded.
  const [failed, setFailed] = useState(!mediaId);
  return <figure className="private-pack__photo">
    {failed ? <div className="private-pack__photo-placeholder" role="status">Photo unavailable</div> : <img src={`/api/agent/media/${mediaId}/preview`} alt={photo.alt} decoding="async" loading={priority ? "eager" : "lazy"} onError={() => setFailed(true)}/>}
    {photo.caption && <figcaption>{photo.caption}</figcaption>}
  </figure>;
}
function StaffPhotos({ photos = [], photoMedia, priority = false }) {
  if (!photos.length) return null;
  return <div className="private-pack__photos" data-single={photos.length === 1 || undefined}>{photos.map((photo, index) => <StaffPhoto key={photo.ref + ":" + index} photo={photo} mediaId={photoMedia[photo.ref]} priority={priority}/>)}</div>;
}

export default function TravelPlanPreview({ api, session, reference, body, isPack = false }) {
  const [state, setState] = useState({ status: "loading" });
  useEffect(() => {
    const abort = new AbortController();
    // Read-only projection request: never retried, writes nothing, and is
    // superseded when the working body changes.
    const timer = window.setTimeout(() => {
      api.post(`/api/agent/travel-plans/${reference}/client-preview`, { responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { body }, signal: abort.signal })
        .then(data => { if (!abort.signal.aborted) setState({ status: "ready", data }); })
        .catch(error => { if (!abort.signal.aborted) setState({ status: "error", message: error?.message || "The preview could not be prepared." }); });
    }, 250);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [api, session.csrfToken, reference, body]);
  if (state.status === "loading") return <AnimatedLoadingState layout="document" count={3} variant="detail" title="Preparing client preview" message={null}/>;
  if (state.status === "error") return <InlineNotice tone="danger" title="Preview unavailable" message={`${state.message} Check the highlighted fields, then reopen the preview.`}/>;
  const { data } = state;
  return <div className={"private-proposal twe-staff-document-preview" + (isPack ? " private-pack" : "")}>
    <TravelDocumentView kind={data.kind} document={data.document} preparedFor={isPack ? body.trip.travellerLabel || "Traveller name" : null}
      documents={data.documents}
      renderPhotos={(photos, display) => <StaffPhotos photos={photos} photoMedia={data.photoMedia} priority={display?.priority}/>}
      renderDocumentAction={() => <small>Sent only to travellers you grant it to</small>}>
      {!isPack && <section className="private-proposal__section private-proposal__response"><h2>Your response</h2><p className="private-proposal__hint">After verifying their email, each participant accepts, declines or requests changes here.</p></section>}
    </TravelDocumentView>
  </div>;
}
