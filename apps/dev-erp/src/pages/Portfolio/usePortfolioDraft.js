import { useCallback, useEffect, useRef, useState } from "react";
import { parsePortfolioContent } from "@faako/validation/portfolio-content";
import { ApiError, apiGet, apiPut } from "../../api/client";

const AUTOSAVE_DELAY_MS = 1200;

const setAt = (value, path, next) => {
  if (!path.length) return next;
  const [key, ...rest] = path;
  const copy = Array.isArray(value) ? [...value] : { ...value };
  copy[key] = setAt(value?.[key], rest, next);
  return copy;
};
export const getAt = (value, path) => path.reduce((item, key) => item?.[key], value);

/**
 * Loads the portfolio draft and saves edits automatically once they pass the shared
 * format. Every editor page uses it, so they behave the same.
 *
 * saveState: "saved" | "saving" | "pending" | "invalid" | "conflict" | "error"
 */
export function usePortfolioDraft() {
  const [state, setState] = useState({ status: "loading" });
  const [saveState, setSaveState] = useState("saved");
  const [issues, setIssues] = useState([]);
  const [saveError, setSaveError] = useState("");
  const latest = useRef({ content: null, revision: 0 });
  const timer = useRef(null);
  const saving = useRef(false);
  const queued = useRef(false);
  const saveStateRef = useRef("saved");
  useEffect(() => { saveStateRef.current = saveState; }, [saveState]);

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const draft = await apiGet("/api/portfolio", { fallbackMessage: "Unable to load the portfolio draft." });
      latest.current = { content: draft.content, revision: draft.revision };
      setState(draft.content ? { status: "ready", content: draft.content, revision: draft.revision, updatedAt: draft.updatedAt, summary: draft.summary } : { status: "empty" });
      setSaveState("saved");
      setIssues([]);
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = useCallback(async () => {
    if (saving.current) { queued.current = true; return; }
    saving.current = true;
    setSaveState("saving");
    const { content, revision } = latest.current;
    try {
      const result = await apiPut("/api/portfolio/draft", { content, baseRevision: revision }, { fallbackMessage: "Unable to save the draft." });
      latest.current = { content: latest.current.content, revision: result.revision };
      setState((current) => ({ ...current, revision: result.revision, updatedAt: new Date().toISOString() }));
      setSaveError("");
      setSaveState(queued.current ? "pending" : "saved");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setSaveState("conflict");
      else if (error instanceof ApiError && error.status === 422) { setIssues(error.payload?.issues || []); setSaveState("invalid"); }
      else { setSaveError(error.message); setSaveState("error"); }
      queued.current = false;
    } finally {
      saving.current = false;
      if (queued.current) { queued.current = false; void save(); }
    }
  }, []);

  /** Changes one value in the draft by its path, for example ["home", "heroTitle"]. */
  const update = useCallback((path, value) => {
    const content = setAt(latest.current.content, path, value);
    latest.current = { ...latest.current, content };
    setState((current) => ({ ...current, content }));
    const result = parsePortfolioContent(content);
    window.clearTimeout(timer.current);
    if (!result.success) { setIssues(result.issues); setSaveState("invalid"); return; }
    setIssues([]);
    setSaveState("pending");
    timer.current = window.setTimeout(() => { timer.current = null; void save(); }, AUTOSAVE_DELAY_MS);
  }, [save]);

  // Leaving with unsaved edits asks first; a pending save is sent straight away.
  useEffect(() => {
    const onLeave = (event) => {
      if (saveState === "pending" || saveState === "saving" || saveState === "invalid") { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [saveState]);
  // When the page closes with an autosave still waiting, send it now.
  useEffect(() => () => {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    if (saveStateRef.current === "pending") void save();
  }, [save]);

  const issueAt = useCallback((path) => issues.find((item) => item.path === path.join("."))?.message || "", [issues]);

  return { ...state, saveState, saveError, issues, issueAt, update, reload: load };
}
