import { useEffect, useMemo, useRef, useState } from "react";
import { ERPModal } from "@faako/ui";
import NavigationIcon from "./NavigationIcon.jsx";

const groups = ["Pages", "Records", "Settings"];
const readRecent = key => {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter(item => typeof item === "string").slice(0, 5) : [];
  } catch { return []; }
};

export default function PortalSearch({ api, navigate, userReference }) {
  const storageKey = `twe.portal.search.recent:${userReference}`;
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(() => readRecent(storageKey));
  const [state, setState] = useState({ loading: false, error: "", items: [] });

  useEffect(() => {
    const shortcut = event => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(true);
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, []);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setState({ loading: false, error: "", items: [] });
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setState(current => ({ ...current, loading: true, error: "" }));
      try {
        const result = await api.get(`/api/agent/search?q=${encodeURIComponent(term)}`, {
          responseMode: "data", signal: controller.signal,
        });
        setState({ loading: false, error: "", items: result.items || [] });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: error.message || "Search is temporarily unavailable.", items: [] });
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, query]);

  const grouped = useMemo(() => groups.map(group => ({ group, items: state.items.filter(item => item.group === group) })).filter(entry => entry.items.length), [state.items]);
  const remember = value => {
    const next = [value.trim(), ...recent.filter(item => item !== value.trim())].filter(Boolean).slice(0, 5);
    setRecent(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  };
  const choose = item => {
    if (!navigate(item.section, item.destination || {})) return;
    remember(query || item.title);
    setOpen(false);
    setQuery("");
  };
  const clearRecent = () => {
    setRecent([]);
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
  };
  const close = () => { setOpen(false); setQuery(""); };

  return <>
    <button type="button" className="twe-global-search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Search records, pages and settings">
      <NavigationIcon name="search"/><span>Search records, pages and settings…</span><kbd>⌘ K</kbd>
    </button>
    <ERPModal open={open} onClose={close} title="Search workspace" size="lg" className="twe-global-search-modal">
      <div className="twe-global-search-field">
        <NavigationIcon name="search"/>
        <input ref={input} type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search records, pages and settings" placeholder="Search records, pages and settings…" autoComplete="off"/>
      </div>
      <div className="twe-global-search-results" aria-live="polite" aria-busy={state.loading}>
        {query.trim().length < 2 && recent.length > 0 && <section>
          <header><h3>Recent searches</h3><button type="button" onClick={clearRecent}>Clear</button></header>
          <ul>{recent.map(item => <li key={item}><button type="button" onClick={() => setQuery(item)}><NavigationIcon name="refresh"/><span>{item}</span></button></li>)}</ul>
        </section>}
        {query.trim().length < 2 && recent.length === 0 && <p className="twe-global-search-status">Type at least two characters to find an enquiry, page or setting.</p>}
        {state.loading && <p className="twe-global-search-status">Searching…</p>}
        {state.error && <p className="twe-global-search-status is-error">{state.error}</p>}
        {!state.loading && !state.error && query.trim().length >= 2 && grouped.length === 0 && <p className="twe-global-search-status">No matching records, pages or settings.</p>}
        {!state.loading && grouped.map(({ group, items }) => <section key={group}>
          <header><h3>{group}</h3></header>
          <ul>{items.map((item, index) => <li key={`${item.section}-${item.title}-${index}`}>
            <button type="button" onClick={() => choose(item)}><span><strong>{item.title}</strong><small>{item.description}</small></span><NavigationIcon name="arrow"/></button>
          </li>)}</ul>
        </section>)}
      </div>
    </ERPModal>
  </>;
}
