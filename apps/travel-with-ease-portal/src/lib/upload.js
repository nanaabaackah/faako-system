import { normalizeApiResponse } from "@faako/api-contracts";

// Fetch does not expose browser upload progress. Keep the same-origin,
// credentialed portal transport while using XHR only for measurable file
// transfer progress; the API still owns validation, permissions and storage.
export function uploadWithProgress(path, { body, headers = {}, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", path, true);
    request.withCredentials = true;
    request.timeout = 120_000;
    request.responseType = "text";
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, String(value)));
    request.upload.addEventListener("progress", event => {
      if (!event.lengthComputable || !event.total) return;
      onProgress?.(Math.min(99, Math.floor((event.loaded / event.total) * 100)));
    });
    // The upload load event marks completion of the transfer, not the server response.
    request.upload.addEventListener("load", () => onProgress?.(100));
    request.addEventListener("load", () => {
      let payload = null;
      try { payload = request.responseText ? JSON.parse(request.responseText) : null; }
      catch { /* Use the fixed fallback below; never expose an unparsed provider response. */ }
      const normalized = normalizeApiResponse(payload, { status: request.status });
      if (request.status >= 200 && request.status < 300 && normalized.ok) {
        onProgress?.(100);
        resolve(normalized.data);
        return;
      }
      const error = new Error(normalized.ok ? "The image upload could not be completed." : normalized.error.message);
      error.status = request.status;
      reject(error);
    });
    request.addEventListener("error", () => reject(new Error("Unable to reach the media service.")));
    request.addEventListener("timeout", () => reject(new Error("The image upload timed out. Check your connection and try again.")));
    request.addEventListener("abort", () => reject(new Error("The image upload was cancelled.")));
    request.send(body);
  });
}
