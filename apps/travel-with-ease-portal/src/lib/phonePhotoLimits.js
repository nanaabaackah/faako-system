// The API accepts images up to 8 MiB; converted phone photos are also kept
// within a 4096 px edge and 20 million pixels. Shared with the worker.
const MAX_EDGE = 4096;
const MAX_PIXELS = 20_000_000;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export function fitSize(width, height, maxEdge = MAX_EDGE) {
  const scale = Math.min(1, maxEdge / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
