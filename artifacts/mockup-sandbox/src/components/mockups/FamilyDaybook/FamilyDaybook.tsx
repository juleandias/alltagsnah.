import { useMemo, useState, type ReactNode } from "react";
import "./familydaybook.css";

type IconName = "home" | "people" | "calendar" | "inbox" | "file" | "bell" | "settings" | "plus" | "arrow" | "clock" | "pin" | "check" | "chevron" | "search" | "more" | "sun" | "heart" | "close";

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-7h6v7" /></>,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.8M18 14a5 5 0 0 1 3 4.5" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="m8 15 2 2 4-4" /></>,
    inbox: <><path d="M4 4h16l2 10v6H2v-6L4 4Z" /><path d="M2 14h5l2 3h6l2-3h5" /></>,
    file: <><path d="M6 3h8l5 5v13H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M14 3v6h5M8 13h8M8 17h6" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 22h4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.7-1.4-2.4L7.1 15a8 8 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1 0 2Z" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    heart: <path d="M20.8 8.8c0 5.3-8.8 11-8.8 11s-8.8-5.7-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z" />,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}

const schedule = [
  { time: "09:30", period: "VORMITTAG", title: "Einkauf & Vorrat", person: "Mutter · Ingrid Weber", helper: "Maren K.", place: "bei Ingrid", category: "Begleitung", color: "mint", state: "Bestätigt" },
  { time: "12:15", period: "MITTAG", title: "Mittagessen vorbereiten", person: "Vater · Klaus Weber", helper: "Familie", place: "zu Hause", category: "Haushalt", color: "peach", state: "Für euch" },
  { time: "15:00", period: "NACHMITTAG", title: "Spaziergang am Stadtpark", person: "Mutter · Ingrid Weber", helper: "Maren K.", place: "Treffpunkt: Haustür", category: "Gesellschaft", color: "lilac", state: "Bestätigt" },
];

const week = [
  { day: "MO", date: "17", mark: "1" }, { day: "DI", date: "18", mark: "" }, { day: "MI", date: "19", mark: "2" },
  { day: "DO", date: "20", mark: "" }, { day: "FR", date: "21", mark: "1" }, { day: "SA", date: "22", mark: "" }, { day: "SO", date: "23", mark: "" },
];

export default function FamilyDaybook() {
  const [mode, setMode] = useState<"day" | "week">("day");
  const [selectedDay, setSelectedDay] = useState("19");
  const [person, setPerson] = useState("Alle");
  const [activeNav, setActiveNav] = useState("Tagesbuch");
  const [showForm, setShowForm] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState("");
  const visibleSchedule = useMemo(() => person === "Alle" ? schedule : schedule.filter((item) => item.person.toLowerCase().includes(person.toLowerCase())), [person]);

  const nav = [
    { label: "Tagesbuch", icon: "home" as const },
    { label: "Angehörige", icon: "people" as const },
    { label: "Termine", icon: "calendar" as const },
    { label: "Anfragen", icon: "inbox" as const, count: "2" },
    { label: "Dokumente", icon: "file" as const },
  ];

  return (
    <main className="daybook">
      <aside className="db-sidebar">
        <div className="db-brand"><div className="db-mark"><Icon name="heart" size={18} /></div><span>alltagsnah</span></div>
        <div className="db-space-label">FAMILIENBEREICH</div>
        <div className="db-family-switch"><div className="db-avatar db-avatar-dark">W</div><div><strong>Familie Weber</strong><small>2 betreute Personen</small></div><Icon name="chevron" size={15} /></div>
        <nav className="db-nav" aria-label="Hauptnavigation">
          {nav.map((item) => <button key={item.label} className={`db-nav-item ${activeNav === item.label ? "is-active" : ""}`} onClick={() => { setActiveNav(item.label); setNotice(`${item.label} ist ausgewählt.`); }}>
            <Icon name={item.icon} size={18} /><span>{item.label}</span>{item.count && <b>{item.count}</b>}
          </button>)}
        </nav>
        <div className="db-sidebar-bottom">
          <div className="db-help-card"><span className="db-help-icon"><Icon name="heart" size={16} /></span><strong>Ein gutes Gefühl,<br />gut begleitet.</strong><p>Fragen? Wir sind für euch da.</p><button onClick={() => setNotice("Unser Team meldet sich gern bei euch.")}>Kontakt aufnehmen <Icon name="arrow" size={14} /></button></div>
          <button className="db-nav-item db-settings" onClick={() => { setActiveNav("Einstellungen"); setNotice("Einstellungen sind ausgewählt."); }}><Icon name="settings" size={18} /><span>Einstellungen</span></button>
          <div className="db-profile"><div className="db-avatar db-avatar-coral">LW</div><div><strong>Lea Weber</strong><small>Familienmanagerin</small></div><button aria-label="Profiloptionen" onClick={() => setNotice("Profiloptionen geöffnet.")}><Icon name="more" size={18} /></button></div>
        </div>
      </aside>

      <section className="db-main">
        <header className="db-topbar">
          <div className="db-breadcrumb">Familienbereich <span>/</span> <strong>{activeNav}</strong></div>
          <div className="db-top-actions"><button className="db-icon-button" aria-label="Suchen" onClick={() => setNotice("Suche ist bereit.")}><Icon name="search" /></button><button className="db-icon-button db-notify" aria-label="Mitteilungen" onClick={() => setNotice("Ihr seid auf dem neuesten Stand.")}><Icon name="bell" /><i /></button><div className="db-top-divider" /><span className="db-date-top">Mittwoch, 19. Juni</span></div>
        </header>

        <div className="db-content">
          <div className="db-heading-row">
            <div><div className="db-kicker"><Icon name="sun" size={15} /> MITTWOCH, 19. JUNI 2024</div><h1>Ein guter Tag,<br className="db-mobile-break" /> gut im Blick.</h1><p className="db-intro">Was für Ingrid und Klaus heute ansteht – an einem Ort.</p></div>
            <button className="db-primary-button" onClick={() => { setShowForm(true); setSubmitted(false); }}><Icon name="plus" size={17} /> Hilfe anfragen</button>
          </div>

          {notice && <div className="db-notice" role="status"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Schließen"><Icon name="close" size={15} /></button></div>}

          <div className="db-workspace">
            <div className="db-schedule-panel">
              <div className="db-panel-heading">
                <div><h2>Euer Tagesbuch</h2><p>Diese Woche · 17–23 Juni</p></div>
                <div className="db-mode-toggle"><button className={mode === "day" ? "selected" : ""} onClick={() => setMode("day")}>Tag</button><button className={mode === "week" ? "selected" : ""} onClick={() => setMode("week")}>Woche</button></div>
              </div>
              <div className="db-week-strip">
                {week.map((item) => <button key={item.date} onClick={() => setSelectedDay(item.date)} className={`db-week-day ${selectedDay === item.date ? "chosen" : ""}`}><span>{item.day}</span><strong>{item.date}</strong><i className={item.mark ? "has-events" : ""}>{item.mark}</i></button>)}
              </div>

              <div className="db-filter-row"><span>ZEIGEN FÜR</span>{["Alle", "Ingrid", "Klaus"].map((name) => <button key={name} className={person === name ? "chosen" : ""} onClick={() => setPerson(name)}>{name === "Alle" ? "Alle" : name}</button>)}<div className="db-filter-avatars"><span className="db-avatar db-avatar-coral">IW</span><span className="db-avatar db-avatar-sage">KW</span></div></div>
              {mode === "day" ? (
                <div className="db-timeline">
                  {visibleSchedule.length > 0 ? visibleSchedule.map((item, index) => <article className="db-event" key={item.time}>
                    <div className="db-event-time">{item.time}<span>{item.period}</span></div>
                    <div className={`db-event-marker ${item.color}`}><i /></div>
                    <button className={`db-event-card ${index === 0 ? "event-featured" : ""}`} onClick={() => setNotice(`${item.title} · ${item.state}. Weitere Termindetails geöffnet.`)}>
                      <div className="db-event-card-top"><span className={`db-pill ${item.color}`}>{item.category}</span><span className="db-event-status"><i />{item.state}</span></div>
                      <h3>{item.title}</h3><p>{item.person}</p>
                      <div className="db-event-foot"><span><span className="db-mini-avatar">{item.helper === "Familie" ? "LW" : "MK"}</span>{item.helper}</span><span><Icon name="pin" size={14} />{item.place}</span><Icon name="chevron" size={16} /></div>
                    </button>
                  </article>) : <div className="db-filter-empty">Heute ist für {person} nichts geplant. Ein freier Moment gehört auch dazu.</div>}
                  <div className="db-open-slot"><span className="db-slot-line" /><button onClick={() => { setShowForm(true); setSubmitted(false); }}><Icon name="plus" size={15} /> Zeit für etwas Neues</button><span className="db-slot-line" /></div>
                </div>
              ) : (
                <div className="db-week-view">{week.map((d) => <button key={d.date} onClick={() => { setSelectedDay(d.date); setMode("day"); }} className={`db-week-row ${selectedDay === d.date ? "active" : ""}`}><span>{d.day}</span><strong>{d.date} Juni</strong><span className="db-week-summary">{d.mark ? `${d.mark} ${Number(d.mark) === 1 ? "Termin" : "Termine"}` : "Noch nichts geplant"}</span><Icon name="chevron" size={15} /></button>)}</div>
              )}
              <div className="db-week-note"><span><Icon name="heart" size={15} /></span><p>Ein ruhiger Tag ist auch ein guter Tag. <strong>Alles in eurem Tempo.</strong></p></div>
            </div>

            <aside className="db-context">
              <div className="db-next-card">
                <div className="db-next-top"><span className="db-next-symbol"><Icon name="clock" size={18} /></span><span>NÄCHSTER TERMIN</span><button onClick={() => setNotice("Termindetails geöffnet.")} aria-label="Mehr zum nächsten Termin"><Icon name="more" size={17} /></button></div>
                <div className="db-next-date">Heute <strong>09:30</strong></div><h3>Einkauf & Vorrat</h3><p>Ingrid · mit Maren K.</p>
                <div className="db-next-location"><Icon name="pin" size={15} />Treffpunkt bei Ingrid</div>
                <button className="db-next-link" onClick={() => setNotice("Der Termin ist als nächstes im Tagesbuch markiert.")}>Termin ansehen <Icon name="arrow" size={15} /></button>
              </div>

              <div className="db-people-card"><div className="db-side-title"><h3>Ingrid & Klaus</h3><button onClick={() => { setActiveNav("Angehörige"); setNotice("Angehörige ist ausgewählt."); }}>Verwalten</button></div>
                <button className="db-person-row" onClick={() => setPerson("Ingrid")}><div className="db-avatar db-avatar-coral">IW</div><span><strong>Ingrid Weber</strong><small>Deine Mutter</small></span><i className="db-presence" /></button>
                <button className="db-person-row" onClick={() => setPerson("Klaus")}><div className="db-avatar db-avatar-sage">KW</div><span><strong>Klaus Weber</strong><small>Dein Vater</small></span><i className="db-presence" /></button>
                <div className="db-care-note"><span><Icon name="heart" size={14} /></span><p>Beide Personen sind in eurer Fürsorge-Übersicht.</p></div>
              </div>

              <button className="db-request-card" onClick={() => { setActiveNav("Anfragen"); setNotice("2 Anfragen warten auf eine Rückmeldung."); }}>
                <span className="db-request-icon"><Icon name="inbox" size={19} /></span><span><strong>2 Anfragen in Bewegung</strong><small>Eine Rückmeldung ist neu</small></span><Icon name="chevron" size={16} />
              </button>
              <div className="db-privacy"><span><Icon name="check" size={14} /></span>Nur Menschen, die ihr einladet, sehen diese Übersicht.</div>
            </aside>
          </div>
          <footer className="db-footer"><span>Alltagsnah <i>·</i> Alltag gemeinsam im Blick</span><button onClick={() => setNotice("Hilfe & Kontakt ist ausgewählt.")}>Hilfe & Kontakt <Icon name="arrow" size={13} /></button></footer>
        </div>
      </section>

      {showForm && <div className="db-modal-scrim" onClick={(event) => { if (event.target === event.currentTarget) setShowForm(false); }}>
        <form className="db-request-modal" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}>
          <button type="button" className="db-modal-close" onClick={() => setShowForm(false)} aria-label="Schließen"><Icon name="close" /></button>
          {submitted ? <div className="db-success"><span><Icon name="check" size={24} /></span><div className="db-kicker">ANFRAGE VORBEREITET</div><h2>Der erste Schritt ist getan.</h2><p>Eure Anfrage für Ingrid ist vorgemerkt. Ein passender Anbieter kann sich bei euch melden.</p><button type="button" className="db-primary-button" onClick={() => { setShowForm(false); setNotice("Eure neue Anfrage wurde vorgemerkt."); }}>Zur Übersicht <Icon name="arrow" size={16} /></button></div> : <>
            <div className="db-kicker">NEUE UNTERSTÜTZUNG</div><h2>Wobei braucht ihr Hilfe?</h2><p>Erzähl uns ein wenig davon. Ihr entscheidet danach gemeinsam, wie es weitergeht.</p>
            <label>Für wen sucht ihr Unterstützung?<select defaultValue="Ingrid Weber"><option>Ingrid Weber</option><option>Klaus Weber</option></select></label>
            <label>Welche Unterstützung wäre hilfreich?<select defaultValue=""><option value="" disabled>Bitte auswählen</option><option>Haushalt</option><option>Einkauf & Besorgungen</option><option>Begleitung & Gesellschaft</option></select></label>
            <label>Ein paar Worte dazu <textarea placeholder="Was wäre im Alltag gerade eine Erleichterung?" rows={3} /></label>
            <button className="db-primary-button db-submit" type="submit">Weiter zur Anfrage <Icon name="arrow" size={16} /></button>
          </>}
        </form>
      </div>}
    </main>
  );
}
