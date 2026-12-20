import { dateKey, eventsOnDay, eventTime } from "../lib/calendar.js";

type CalendarEvent = { id: string; title: string; start: string; end: string; allDay: boolean; location: string; path: string };
const node = (tag: string, text: string, className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};
const validDate = (value: string | null): value is string => !!value && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// Build-produced published events only. Values are rendered as text, never HTML.
function readEvents(raw: string | undefined): CalendarEvent[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(event => event && typeof event.title === "string" && typeof event.id === "string" &&
      [event.start, event.end].every(value => typeof value === "string" && Number.isFinite(Date.parse(value))) &&
      typeof event.path === "string" && /^\/events\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.path))
      .map(event => ({ ...event, allDay: false, location: typeof event.location === "string" ? event.location : "" }));
  } catch { return []; }
}

class MonthCalendar extends HTMLElement {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = "true";
    const events = readEvents(this.dataset.events);
    const today = dateKey(new Date());
    const requested = new URLSearchParams(location.search).get("date");
    let selected = validDate(requested) ? requested : today;
    let year = Number(selected.slice(0, 4)), month = Number(selected.slice(5, 7)) - 1;
    const status = this.querySelector<HTMLElement>("[data-month-status]")!;
    const body = this.querySelector<HTMLTableSectionElement>("tbody")!;
    const label = this.querySelector<HTMLElement>("[data-month-label]")!;
    const longDate = (date: string) => new Intl.DateTimeFormat("en-GH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(date));
    const agenda = () => {
      this.querySelector("[data-agenda-title]")!.textContent = longDate(selected);
      const container = this.querySelector("[data-agenda-events]")!;
      container.replaceChildren();
      const matches = eventsOnDay(events, selected);
      if (!matches.length) container.append(node("p", "No events scheduled for this day."));
      for (const event of matches) {
        const article = node("article", "", "month-agenda-event");
        article.append(node("h5", event.title), node("p", eventTime(event)));
        if (event.location) article.append(node("p", event.location));
        const link = document.createElement("a");
        link.href = event.path;
        link.className = "text-link";
        link.textContent = "View full event";
        link.setAttribute("aria-label", `View full event: ${event.title}`);
        article.append(link);
        container.append(article);
      }
    };
    const select = (date: string, focus = false) => {
      selected = date;
      for (const button of this.querySelectorAll<HTMLButtonElement>("[data-day]")) {
        const active = button.dataset.day === date;
        button.tabIndex = active ? 0 : -1;
        button.setAttribute("aria-pressed", String(active));
        if (active && focus) button.focus();
      }
      agenda();
    };
    const render = () => {
      const focusedDay = this.contains(document.activeElement) ? (document.activeElement as HTMLElement)?.dataset.day : undefined;
      label.textContent = new Intl.DateTimeFormat("en-GH", { month: "long", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(Date.UTC(year, month, 1)));
      const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
      const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const now = dateKey(new Date());
      let monthTotal = 0;
      body.replaceChildren();
      for (let row = 0; row < 6; row++) {
        const tr = document.createElement("tr");
        for (let col = 0; col < 7; col++) {
          const cell = document.createElement("td"), day = row * 7 + col - offset + 1;
          if (day > 0 && day <= count) {
            const date = dateKey(new Date(Date.UTC(year, month, day))), matches = eventsOnDay(events, date);
            const button = document.createElement("button");
            button.type = "button"; button.dataset.day = date; button.className = "month-day";
            button.append(node("span", String(day)));
            if (matches.length) button.dataset.hasEvents = "true";
            button.setAttribute("aria-label", longDate(date) + (date === now ? ", today" : "") + ", " + matches.length + " events");
            if (date === now) button.setAttribute("aria-current", "date");
            if (matches.length) button.title = matches.map(event => event.title).join("; ");
            button.addEventListener("click", () => select(date));
            button.addEventListener("keydown", event => {
              const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: 1 - day, End: count - day };
              if (!(event.key in offsets)) return;
              event.preventDefault();
              select(dateKey(new Date(Date.UTC(year, month, Math.max(1, Math.min(count, day + offsets[event.key]))))), true);
            });
            cell.append(button);
          }
          tr.append(cell);
        }
        body.append(tr);
      }
      const monthStart = Date.parse(dateKey(new Date(Date.UTC(year, month, 1))) + "T00:00:00Z"), monthEnd = Date.parse(dateKey(new Date(Date.UTC(year, month + 1, 1))) + "T00:00:00Z");
      monthTotal = events.filter(event => Date.parse(event.start) < monthEnd && Date.parse(event.end) > monthStart).length;
      status.textContent = monthTotal ? monthTotal + (monthTotal === 1 ? " event" : " events") + " this month. Select a day for details." : "No events are scheduled for this month.";
      select(selected);
      if (focusedDay) this.querySelector<HTMLButtonElement>('[data-day="' + focusedDay + '"]')?.focus({ preventScroll: true });
    };
    const show = (nextYear: number, nextMonth: number) => {
      year = nextYear; month = nextMonth;
      const prefix = dateKey(new Date(Date.UTC(year, month, 1))).slice(0, 7);
      if (!selected.startsWith(prefix)) selected = today.startsWith(prefix) ? today : prefix + "-01";
      render();
    };
    const move = (offset: number) => { const date = new Date(Date.UTC(year, month + offset, 1)); show(date.getUTCFullYear(), date.getUTCMonth()); };
    this.querySelector("[data-month-prev]")!.addEventListener("click", () => move(-1));
    this.querySelector("[data-month-next]")!.addEventListener("click", () => move(1));
    this.querySelector("[data-month-today]")!.addEventListener("click", () => {
      const now = dateKey(new Date()); selected = now;
      show(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1);
    });
    render();
  }
}
if (!customElements.get("month-calendar")) customElements.define("month-calendar", MonthCalendar);
