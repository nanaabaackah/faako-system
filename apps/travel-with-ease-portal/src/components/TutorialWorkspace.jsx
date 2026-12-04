import { useCallback, useEffect, useRef, useState } from "react";
import { GuidedTour } from "@faako/ui/GuidedTour";
import "@faako/ui/guided-tour.css";
import "../styles/tutorials.css";
import Button from "./ActionButton.jsx";
import NavigationIcon from "./NavigationIcon.jsx";
import { InlineNotice } from "@faako/ui";

export default function TutorialWorkspace({ api, session, navigate, section }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    try {
      setData(await api.get("/api/auth/tutorials", { responseMode: "data" }));
      setError("");
    } catch {
      setError(
        "Your tutorial progress could not be loaded. The workspace is still available.",
      );
    }
  }, [api]);
  useEffect(() => {
    load();
  }, [load]);
  const steps = data?.catalogue.flatMap((tour) => tour.steps) || [];
  const index = Math.max(
    0,
    steps.findIndex((step) => step.id === data?.progress.position),
  );
  const step = steps[index];
  const completedCount = data?.progress.completed?.length || 0;
  const active =
    data?.progress.enabled && data.progress.status === "active" && !dismissed;
  async function act(type, extra = {}) {
    if (inFlight.current || !data) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api.post("/api/auth/tutorials", {
        json: { type, ...extra, revision: data.progress.revision },
        responseMode: "data",
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setData(result);
      setDismissed(false);
      if (result.progress.enabled && result.progress.status === "active") {
        const next = result.catalogue
          .flatMap((tour) => tour.steps)
          .find((item) => item.id === result.progress.position);
        if (next && next.module !== section && navigate(next.module) === false)
          setDismissed(true);
      }
    } catch {
      setError(
        "Progress was not saved. Reload progress before trying again. No workspace content was changed.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <footer
      className="tutorial-footer"
      data-tour="tutorial-footer"
      aria-label="Workspace tutorials"
    >
      <details className="tutorial-menu">
        <summary>
          <span className="tutorial-menu__icon" aria-hidden="true"><NavigationIcon name="questionnaire" /></span>
          <span><strong>Help &amp; tutorials</strong><small>{data ? `${completedCount} of ${steps.length} steps completed` : "Loading progress…"}</small></span>
          <span className="tutorial-menu__chevron" aria-hidden="true"><NavigationIcon name="down" /></span>
        </summary>
        <div className="tutorial-hub">
          <header className="tutorial-hub__header">
            <div><h2>Workspace guides</h2><p>Choose a walkthrough or continue where you stopped.</p></div>
            <Button type="button" icon={data?.progress.enabled ? "check" : "arrow"}
              aria-pressed={Boolean(data?.progress.enabled)} disabled={!data || busy}
              onClick={() => act("toggle", { enabled: !data.progress.enabled })}>
              Tutorial mode {data?.progress.enabled ? "on" : "off"}
            </Button>
          </header>
          {data && <div className="tutorial-progress" aria-label={`${completedCount} of ${steps.length} tutorial steps completed`}>
            <span style={{ width: `${steps.length ? Math.min(100, (completedCount / steps.length) * 100) : 0}%` }} />
          </div>}
          <div className="tutorial-footer-controls" aria-label="Tutorial controls">
            <Button type="button" icon="arrow" disabled={!data || busy} onClick={() => act("resume")}>Resume tutorial</Button>
            <Button type="button" icon="refresh" variant="ghost" disabled={!data || busy} onClick={() => act("restart")}>Restart tutorial</Button>
            <Button type="button" icon="check" variant="ghost" disabled={!data || busy} onClick={() => act("complete")}>Mark tutorial completed</Button>
          </div>
          {data && <section className="tutorial-catalogue" aria-labelledby="tutorial-catalogue-heading">
            <h3 id="tutorial-catalogue-heading">Available tutorials</h3>
            <div className="tutorial-list">
              {data.catalogue.map((tour) => {
                const complete = tour.steps.every(item => data.progress.completed.includes(item.id));
                return <button type="button" key={tour.id} className="tutorial-card" disabled={busy}
                  onClick={() => act("launch", { tutorialId: tour.id })}>
                  <span className="tutorial-card__icon" aria-hidden="true"><NavigationIcon name={complete ? "check" : "content"}/></span>
                  <span><strong>{tour.title}</strong><small>{tour.steps.length} step{tour.steps.length === 1 ? "" : "s"}</small></span>
                  <span className={`tutorial-card__status${complete ? " is-complete" : ""}`}>{complete ? "Completed" : "Start"}</span>
                </button>;
              })}
            </div>
          </section>}
        </div>
      </details>
      {error && (
        <div className="tutorial-error" role="alert">
          <InlineNotice tone="danger" title="Tutorial progress unavailable" message={error}/>
          <Button type="button" disabled={busy} onClick={load}>
            Reload progress
          </Button>
        </div>
      )}
      {data?.progress.enabled &&
        data.progress.status === "new" &&
        !dismissed && (
          <GuidedTour
            step={{
              id: "welcome-introduction",
              target: "workspace",
              title: "Welcome to Travel With Ease",
              description:
                "Take a quick tour of your workspace. You can skip it anytime.",
            }}
            position={1}
            total={steps.length + 1}
            busy={busy}
            onNext={() => act("start")}
            onBack={() => {}}
            onSkip={() => {
              setDismissed(true);
              act("skip");
            }}
          />
        )}
      {active && step && section === step.module && (
        <GuidedTour
          step={step}
          position={index + 1}
          total={steps.length}
          busy={busy}
          onNext={() => act("next")}
          onBack={() => act("back")}
          onSkip={() => {
            setDismissed(true);
            act("skip");
          }}
        />
      )}
    </footer>
  );
}
