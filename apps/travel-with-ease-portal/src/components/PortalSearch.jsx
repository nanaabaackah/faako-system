import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ERPModal } from "@faako/ui";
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
  const [state, setState] = useState({ loading: false, error: "", items: [], alternatives: [] });
  const [selected, setSelected] = useState("");
  const [retry, setRetry] = useState(0);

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
    if (!open || term.length < 2) {
      setState({ loading: false, error: "", items: [], alternatives: [] });
      return undefined;
    }
    const controller = new AbortController();
    setState({ loading: true, error: "", items: [], alternatives: [] });
    const timer = setTimeout(async () => {
      try {
        const result = await api.get(`/api/agent/search?q=${encodeURIComponent(term)}`, {
          responseMode: "data", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setState({ loading: false, error: "", items: result.items || [], alternatives: result.alternatives || [] });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: error.message || "Search is temporarily unavailable.", items: [], alternatives: [] });
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, query, open, retry]);

  const grouped = useMemo(() => groups.map(group => ({ group, items: state.items.filter(item => item.group === group) })).filter(entry => entry.items.length), [state.items]);
  const canRefine = state.items.length > 6 && grouped.length > 1;
  // Suggestions are limited to non-record destinations; do not duplicate private names.
  const suggestions = [...new Set(state.items.filter(item => item.group !== "Records").map(item => item.title).filter(title => title.toLowerCase() !== query.trim().toLowerCase() && title.toLowerCase().startsWith(query.trim().toLowerCase())))].slice(0, 3);
  const updateQuery = value => { setSelected(""); setQuery(value); };
  const remember = value => {
    const next = [value.trim(), ...recent.filter(item => item !== value.trim())].filter(Boolean).slice(0, 5);
    setRecent(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  };
  const choose = item => {
    if (!navigate(item.section, item.destination || {})) return;
    remember(query || item.title);
    setOpen(false);
    updateQuery("");
  };
  const clearRecent = () => {
    setRecent([]);
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
  };
  const close = () => { setOpen(false); updateQuery(""); };

  return <>
    <button type="button" className="twe-global-search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Search records, pages and settings">
      <NavigationIcon name="search"/><span>Search records, pages and settings…</span><kbd>⌘ K</kbd>
    </button>
    <ERPModal open={open} onClose={close} title="Search workspace" size="lg" className="twe-global-search-modal">
      <div className="twe-global-search-field">
        <NavigationIcon name="search"/>
        <input ref={input} type="search" value={query} maxLength={80} onChange={event => updateQuery(event.target.value)} aria-label="Search records, pages and settings" placeholder="Search records, pages and settings…" autoComplete="off"/>
      </div>
      <div className="twe-global-search-results" aria-live="polite" aria-busy={state.loading}>
        {query.trim().length < 2 && recent.length > 0 && <section>
          <header><h3>Recent searches</h3><button type="button" onClick={clearRecent}>Clear</button></header>
          <ul>{recent.map(item => <li key={item}><button type="button" onClick={() => updateQuery(item)}><NavigationIcon name="refresh"/><span>{item}</span></button></li>)}</ul>
        </section>}
        {query.trim().length < 2 && recent.length === 0 && <p className="twe-global-search-status">Type at least two characters to find an enquiry, page or setting.</p>}
        {state.loading && <p className="twe-global-search-status">Searching…</p>}
        {state.error && <><p className="twe-global-search-status is-error">{state.error}</p><Button type="button" onClick={() => setRetry(value => value + 1)}>Retry</Button></>}
        {!state.loading && !state.error && query.trim().length >= 2 && grouped.length === 0 && <section>
          <p className="twe-global-search-status">No matches. Try these instead.</p>
          <ul>{state.alternatives.map(item => <li key={item.title}><button type="button" onClick={() => choose(item)}>{item.title}<NavigationIcon name="arrow"/></button></li>)}</ul>
        </section>}
        {!state.loading && !state.error && suggestions.length > 0 && <section aria-label="Search suggestions"><ul>{suggestions.map(title => <li key={title}><button type="button" aria-label={`Search for ${title}`} onClick={() => updateQuery(title)}>{title}<NavigationIcon name="search"/></button></li>)}</ul></section>}
        {canRefine && <section role="group" aria-label="Refine results"><ul>{["", ...grouped.map(entry => entry.group)].map(group => <li key={group}><button type="button" aria-pressed={selected === group} onClick={() => setSelected(group)}>{group || "All"}</button></li>)}</ul></section>}
        {!state.loading && grouped.filter(entry => !canRefine || !selected || entry.group === selected).map(({ group, items }) => <section key={group}>
          <header><h3>{group}</h3></header>
          <ul>{items.map((item, index) => <li key={`${item.section}-${item.title}-${index}`}>
            <button type="button" onClick={() => choose(item)}><span><strong>{item.title}</strong><small>{item.description}</small></span><NavigationIcon name="arrow"/></button>
          </li>)}</ul>
        </section>)}
      </div>
    </ERPModal>
  </>;
}
