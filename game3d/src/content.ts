// Texts of the sections below the 3D view.

import type { View } from "./scenarios";
import { checkIconHtml, scenarioIconHtml } from "./ui/icons";

/** false while the figures are being computed: the page then names no result and has no figures section. Back to true together with
 *  new figures.json files (tools/figures.py); nothing else has to change. */
export const SHOW_FIGURES = true;

/** what is wrong today: measured, seen on site, reported by the police or the press, or read from the city's map, never taken from the simulation */
export const PROBLEMS: { title: string; text: string; source: string; view: View }[] = [
  // the crash: no speed, nobody's name, and no promise that an idea would have prevented it
  { title: "Gerade Zufahrt auf die Schule", text: "Die Straße aus dem Nordwesten führt gerade auf die Schule zu und biegt erst in der Kreuzung ab. Außer der Ampel bremst hier nichts ein zu schnelles Auto. Am 5. Dezember 2026 durchbrach nachts ein Auto die Schulmauer. Davor standen nur ein Ampelmast, Blumenbeete und ein Baum. Selbst ein Anprallschutz, der mit einem Auto bei 64 km/h geprüft ist, hält ein schnelleres Auto nicht sicher auf.", source: "Polizei und Medienberichte. Die Ursache ist laut Polizei ungeklärt.", view: "approach" },
  { title: "Gleiche Grünphase für Kinder und Autos", text: "Vor der Schule haben die Kinder und die abbiegenden Autos aus dem Nordwesten zur selben Zeit Grünphase. Die Autos müssen den Kindern Vorrang geben.", source: "Vor Ort gemessen am 18. Dezember 2026.", view: "conflict" },
  { title: "Fast 24 Meter über die Straße", text: "Der Schutzweg vor der Schule führt über vier Fahrstreifen und einen Radstreifen. Dazwischen liegen zwei Inseln, eine davon ist sehr klein.", source: "Stadtplan: 23,6 Meter von Randstein zu Randstein.", view: "wide" },
  // red at this crossing, from the raw taps: 76, 86 and 92 s
  { title: "Lange Wartezeit an der Ampel", text: "Vor der Schule zeigt die Ampel den Kindern bis zu eineinhalb Minuten lang Rot. Viele Menschen queren deshalb lieber am Biberhaufenweg.", source: "Rotphasen vor Ort gemessen am 18. Dezember 2026, das Ausweichen vor Ort beobachtet.", view: "child" },
  { title: "Zwei Querungen, dann Stau", text: "Viele Jugendliche steigen aus dem Bus 97A und queren zweimal: zuerst die Langobardenstraße, dann den Biberhaufenweg. Ein guter Weg zum Gymnasium fehlt ihnen. Autos stauen sich bis auf den Schutzweg.", source: "Vor Ort beobachtet im Dezember 2026. Die Simulation zeigt das noch nicht.", view: "zebra" },
  { title: "Viel Asphalt, wenig Dorf", text: "Aspern war bis 1904 eine eigene Gemeinde. Heute prägen vier bis fünf Fahrstreifen den Platz zwischen Schule und Kirche. Er ist staubig und lädt nicht zum Bleiben ein.", source: "Vor Ort beobachtet. Geschichte: Wien Geschichte Wiki.", view: "overview" },
];

export interface OwnIdea {
  title: string;
  text: string;
  /** numbers of the problems above, from 1 */
  helps?: number[];
  helpsNote?: string;
  price?: string;
  state: "simuliert" | "wird gerechnet" | "💡 Idee";
  /** scenario the button switches the 3D view to */
  show?: string;
}
/** from the smallest to the largest intervention, not a ranking */
export const OWN_IDEAS: OwnIdea[] = [
  { title: "Neue Ampelschaltung", text: "Die Kinder haben eine eigene Grünphase, während die abbiegenden Autos warten. Umgestellt wird nur die Ampel — auf Wunsch ergänzt um eine Ampel am Biberhaufenweg (Süd oder Nord).", helps: [2], helpsNote: "Am Schutzweg vor der Schule haben Kinder und abbiegende Autos nicht mehr gleichzeitig Grünphase.", price: "Kein Umbau an der Hauptkreuzung. Die Zufahrt und die Breite des Schutzwegs bleiben unverändert; die simulierten Wartezeiten stehen unten in den Zahlen.", state: "simuliert", show: "today_eigenes_gruen_school_rush" },
  { title: "Ampel statt Polizei am Biberhaufenweg", text: "Eine Ergänzung zu jeder Idee: Eine Ampel hält die Autos an, während die Kinder queren — am bestehenden Schutzweg im Süden oder als neue Anforderungsampel bei der versetzten Haltestelle im Norden.", helpsNote: "Noch offen. Den Stau auf dem Schutzweg zeigt die Simulation nicht.", price: "Eine neue Ampel. Die simulierten Wartezeiten für Kinder und Autos stehen unten in den Zahlen.", state: "simuliert", show: "today_eigenes_gruen_biber_nord_mit_c3_school_rush" },
  { title: "Mit dem Bus bis zum Gymnasium", text: "Beim Gymnasium gibt es schon eine Haltestelle, dort hält der 98A. Der 97A biegt vorher ab. Ein kleiner Umweg am Morgen oder eine zusätzliche Haltestelle könnte vielen Jugendlichen beide Querungen ersparen.", helps: [5], price: "Andere Fahrgäste sind ein paar Minuten länger unterwegs. Wie viele Jugendliche umsteigen würden, ist noch nicht gezählt.", state: "💡 Idee" },
  // problem 3: one lane, an island, one lane. No metres: 3.2 m per lane between the kerbs may be too narrow for a bus
  { title: "Kleiner Kreisverkehr", text: "Ein kompakter Kreisverkehr mit grüner Mitte. Vor dem Kreis fädeln die zwei Fahrstreifen aus dem Nordwesten im Reißverschluss auf einen ein. Seine Schutzwege haben Ampeln und eine Mittelinsel.", helps: [1, 2, 3, 4], helpsNote: "Bei 1 müssen alle Autos vor dem Kreis abbremsen und einlenken. Ob seine Mitte ein sehr schnelles Auto aufhält, ist noch zu prüfen. Bei 3 quert man je einen Fahrstreifen, dazwischen liegt eine Insel. Bei 4 zeigen die Zahlen unten das kürzere Warten.", price: "Ein großer Umbau und mehr Autos in den Nebenstraßen (siehe Zahlen unten).", state: "simuliert", show: "k4a_kreisverkehr_school_rush" },
  { title: "Turbokreisverkehr", text: "Ein kompakter 35-m-Kreisverkehr mit früher Vorsortierung am Siegesplatz: Der rechte Fahrstreifen führt baulich getrennt direkt in den Bypass Richtung Aspernstraße, der linke in den inneren Kreisstreifen Richtung Biberhaufenweg. Alle Schutzwege haben eigene Ampeln und Mittelinseln.", helps: [1, 2, 3, 4], helpsNote: "Autos aus dem Osten überholen im Kreis nicht mehr Richtung Nordwest, und vor der Schule queren Kinder an eigenen Ampeln über eine Mittelinsel.", price: "Ein großer Umbau, der Kirchhofmauer und bestehende Bäume unberührt lässt. Schleppkurven für 18 m lange Gelenkbusse, Spurtreue und Unfälle prüft die Simulation nicht.", state: "simuliert", show: "k4b_semi_turbo_school_rush" },
  { title: "Dorfplatz Aspern", text: "Rund um Schule, Kirche und Löwe entsteht wieder ein Platz: Bäume statt Asphalt, schmale Fahrbahnen, langsame Autos. Die Zufahrt macht einen Bogen und zeigt nicht mehr auf die Schule. Alle drei Schutzwege sind kurz und haben eine eigene Grünphase.", helps: [1, 3, 6], helpsNote: "Die geschwungene Zufahrt zielt nicht mehr auf die Schulmauer, und die Schutzwege sind deutlich kürzer. Ob Autos dort von selbst langsamer fahren, kann die Simulation nicht beweisen.", price: "Ein großer Umbau mit engeren Fahrbahnen; die simulierten Wartezeiten und Verkehrszahlen stehen unten.", state: "simuliert", show: "k2d_dorfplatz_school_rush" },
];

/** how: the way we approximated the value until somebody counts it */
export const MISSING: { title: string; settles: string; how?: string; who: string }[] = [
  { title: "Kinder am Schutzweg mit Polizei", settles: "Wie viele kommen von welcher Haltestelle, und wie groß sind die Gruppen? Vor Ort queren große Gruppen, zum Teil im Dunkeln, während Autos von der Löwenschule zurückstauen und auf dem Schutzweg stehen. In der Simulation sind es weniger Kinder, und dieser Stau fehlt. Offen ist auch, wie oft und wie lange die Polizei den Verkehr anhält.", who: "Polizeiinspektion, Schulen, Eltern" },
  { title: "Abbiegende Fahrzeuge je Fahrstreifen", settles: "Entscheidet, ob ein Fahrstreifen im Kreis ausreicht. Auf der Langobardenstraße reichte der Stau vor Ort mindestens etwa 150 Meter zurück, in der Simulation ist er deutlich kürzer. Auch die vielen Autos, die in den Asperner Friedhofweg abbiegen, fehlen ihr noch.", who: "MA 46, eine Zählung vor Ort" },
  { title: "Jugendliche im Bus 97A", settles: "Wie viele Jugendliche steigen in der Früh aus dem 97A und gehen zum Gymnasium? Das zeigt, ob eine andere Busführung hilft.", how: "25 Jugendliche je Klasse, 4 Klassen je Jahrgang und 8 Jahrgänge ergeben 800. Einige gehen früher ab, also rechnen wir mit 740. Fast alle kommen mit Öffis oder zu Fuß, denn zum Autofahren sind sie zu jung. Etwa die Hälfte, rund 370, kommt vermutlich aus dem Norden hier vorbei. Im Süden, Richtung Lobau, wohnen wohl weniger Menschen. Wie viele davon im 97A sitzen, wissen wir nicht.", who: "Gymnasium, Wiener Linien, Eltern" },
  { title: "Kinder an den anderen Schutzwegen", settles: "Zeigt, welcher Weg am meisten Schutz braucht und wie groß die Gruppen sind.", who: "Volksschule Aspern, Löwenschule, Eltern" },
  { title: "Geschwindigkeiten vor der Schule", settles: "Zeigt, ob Tempo ein eigenes Problem ist, vor allem außerhalb der Stauzeiten.", who: "MA 46, Polizei" },
  { title: "Unfälle mit Ort und Hergang", settles: "Zeigt, wo schon etwas passiert ist und ob eine Idee genau dort hilft.", who: "Statistik Austria, Polizei, Bezirksvorstehung" },
];

/** what real data already changed */
export const MEASURED = {
  title: "Ampelzeiten",
  when: "Gemessen am 18. Dezember 2026, morgens, wenige Umläufe",
  open: "Noch offen: wie lange die Grünphase am Schutzweg Siegesplatz dauert und wann sie am Schutzweg im Nordwesten beginnt. Das vollständige Ampelprogramm könnten MA 33 und MA 46 haben.",
};

export const IDEAS: { title: string; text: string; open: string }[] = [
  { title: "Vorsprung für Kinder an der Ampel", text: "Die Grünphase der Kinder beginnt einige Sekunden früher. Sie sind schon auf dem Schutzweg, bevor Autos abbiegen.", open: "Offen ist, ob das bei großen Gruppen reicht." },
  { title: "Brücke oder Unterführung", text: "Kinder und Autos begegnen sich nicht mehr.", open: "Offen sind der Platz für lange Rampen, die Kosten und wie viele den Umweg wirklich gehen." },
  { title: "Durchfahrtssperren in den Nebenstraßen", text: "Wohnstraßen bleiben erreichbar, taugen aber nicht mehr als Abkürzung.", open: "Offen ist, ob die Hauptkreuzung den Verkehr dann bewältigt." },
];

export function showContent(issuesUrl: string, at: (view: View) => void, show: (id: string) => void): void {
  const $ = (id: string) => document.getElementById(id)!;
  $("problems").innerHTML = PROBLEMS.map((p, i) => `<article class="problem"><span class="no" aria-hidden="true">${i + 1}</span><h3><span class="unseen">Problem ${i + 1}: </span>${p.title}</h3><p>${p.text}</p><p class="who">${p.source}</p><button class="go" data-view="${p.view}">Ort in 3D ansehen<span class="unseen">: ${p.title}</span></button></article>`).join("");
  const helps = (i: OwnIdea) => (i.helps || i.helpsNote ? `<div><dt>Hilft bei</dt><dd>${i.helps ? `<ul>${i.helps.map((n) => `<li><b>${n}</b> ${PROBLEMS[n - 1].title}</li>`).join("")}</ul>` : ""}${i.helpsNote ? `<p>${i.helpsNote}</p>` : ""}</dd></div>` : "");
  const stateTag = (i: OwnIdea) =>
    i.state === "simuliert"
      ? `<span class="tag state simuliert">${checkIconHtml()}Simuliert</span>`
      : `<span class="tag state">${i.state}</span>`;
  $("own-ideas").innerHTML =
    OWN_IDEAS.map((i) => `<article class="plan">${stateTag(i)}<h3 class="plan-title">${scenarioIconHtml(i.show)}<span>${i.title}</span></h3><p>${i.text}</p>${i.price ? `<dl>${helps(i)}<div><dt>Preis</dt><dd>${i.price}</dd></div></dl>` : ""}${i.show ? `<button class="go" data-show="${i.show}">In 3D ansehen<span class="unseen">: ${i.title}</span></button>` : ""}</article>`).join("") +
    `<article class="plan own"><h3>+ Ihre Idee</h3><p>Was würden Sie an dieser Kreuzung ändern?</p><a class="go" href="#ideen">Mitmachen</a></article>`;
  $("problems").querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.addEventListener("click", () => at(b.dataset.view as View)));
  $("own-ideas").querySelectorAll<HTMLButtonElement>("[data-show]").forEach((b) => b.addEventListener("click", () => show(b.dataset.show!)));
  document.querySelectorAll<HTMLButtonElement>(".survey-note [data-show], #stadtstrasse [data-show]").forEach((b) => b.addEventListener("click", () => show(b.dataset.show!)));
  document.getElementById("missing")!.innerHTML = `<article class="measured"><p class="verdict better">schon gemessen</p><h3>${MEASURED.title}</h3><p class="when">${MEASURED.when}</p><p class="who">${MEASURED.open}</p></article><div class="items">${MISSING.map((m) => `<article class="item"><h3>${m.title}</h3><p>${m.settles}</p>${m.how ? `<p class="how"><strong>So haben wir es angenähert:</strong> ${m.how}</p>` : ""}<p class="who">Könnte es haben: ${m.who}</p></article>`).join("")}</div>`;
  document.getElementById("ideas")!.innerHTML = `<div class="ideas">${IDEAS.map((i) => `<article class="card"><span class="tag plain">💡 Idee</span><h3>${i.title}</h3><p>${i.text}</p><p class="who">${i.open}</p></article>`).join("")}</div>`;
  const btn = document.getElementById("contact") as HTMLButtonElement;
  const line = $("contact-line");
  line.hidden = true;
  line.textContent = "";
  const modal = $("submit-modal");
  const modalIntro = modal.querySelector<HTMLElement>(".modal-intro");
  const modalList = modal.querySelector<HTMLElement>(".modal-list");
  const closeBtn = document.getElementById("submit-modal-close") as HTMLButtonElement;
  const action = $("submit-modal-action");
  const url = issuesUrl.trim();
  const fallbackHtml = url
    ? `<a class="cta modal-cta" href="${url}" target="_blank" rel="noopener noreferrer">Auf GitHub einreichen →</a>`
    : `<p class="modal-status"><span class="tag plain">In Vorbereitung</span> Ein öffentliches GitHub-Projekt zum Einreichen und Mitverfolgen von Ideen und Daten ist in Vorbereitung.</p>`;
  action.innerHTML = fallbackHtml;

  interface SubmitConfig {
    enabled: boolean;
    turnstileSiteKey: string;
    publicIssues: boolean;
  }
  interface TurnstileApi {
    render(el: HTMLElement, opts: { sitekey: string; theme?: string; callback?: (t: string) => void; "expired-callback"?: () => void }): string;
    reset(id?: string): void;
  }
  let probed = false;
  let activeCfg: SubmitConfig | null = null;
  let showingDone = false;
  let modalOpenedAt = 0;
  let turnstileToken = "";
  let turnstileWidgetId: string | null = null;

  const setIntroVisible = (show: boolean) => {
    if (modalIntro) modalIntro.hidden = !show;
    if (modalList) modalList.hidden = !show;
  };

  const loadTurnstile = (siteKey: string, slot: HTMLElement) => {
    const mount = () => {
      const ts = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (!ts) return;
      turnstileWidgetId = ts.render(slot, {
        sitekey: siteKey,
        theme: "light",
        callback: (t) => {
          turnstileToken = t;
        },
        "expired-callback": () => {
          turnstileToken = "";
        },
      });
    };
    if ((window as unknown as { turnstile?: TurnstileApi }).turnstile) {
      mount();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile="1"]');
    if (existing) {
      existing.addEventListener("load", mount, { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.defer = true;
    s.dataset.turnstile = "1";
    s.addEventListener("load", mount, { once: true });
    document.head.appendChild(s);
  };

  const renderSuccess = (cfg: SubmitConfig, issueUrl?: string | null) => {
    showingDone = true;
    setIntroVisible(false);
    action.innerHTML = `
      <div class="sf-done" role="status" aria-live="polite">
        <div class="sf-mail-anim" aria-hidden="true">
          <svg class="sf-mail-svg" viewBox="0 0 72 72" width="72" height="72" fill="none">
            <circle class="sf-mail-ring" cx="36" cy="36" r="32" stroke="currentColor" stroke-width="2" />
            <g class="sf-mail-plane">
              <path d="M19 35.5L52 21L41.5 51.5L34.5 39.5L19 35.5Z" fill="#fff" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" />
              <path d="M52 21L34.5 39.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </g>
            <g class="sf-mail-badge">
              <circle cx="53" cy="51" r="10.5" fill="#2d6a4f" />
              <path d="M48.5 51.2L51.6 54.3L57.8 48" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" />
            </g>
          </svg>
        </div>
        <h3>Vielen Dank! Ihr Beitrag ist unterwegs.</h3>
        <p class="sf-done-note">${cfg.publicIssues ? "Ihr Beitrag ist jetzt direkt als öffentlicher Eintrag auf GitHub gespeichert. Wir schauen uns neue Ideen der Reihe nach an und prüfen sie nach denselben Maßstäben." : "Ihr Beitrag ist bei uns eingegangen. Wir schauen uns neue Ideen der Reihe nach an und prüfen sie nach denselben Maßstäben."}</p>
        <div class="sf-done-actions">
          ${issueUrl ? `<a class="cta sf-done-primary" href="${issueUrl}" target="_blank" rel="noopener noreferrer">Eintrag auf GitHub ansehen →</a>` : ""}
          <div class="sf-done-row">
            <button type="button" id="sf-another" class="sf-btn-secondary">Noch eine Idee einsenden</button>
            <button type="button" id="sf-close-done" class="sf-btn-ghost">Schließen</button>
          </div>
        </div>
      </div>`;
    const anotherBtn = document.getElementById("sf-another") as HTMLButtonElement | null;
    const closeDoneBtn = document.getElementById("sf-close-done") as HTMLButtonElement | null;
    anotherBtn?.addEventListener("click", () => {
      modalOpenedAt = Date.now();
      renderForm(cfg);
    });
    closeDoneBtn?.addEventListener("click", closeModal);
    (anotherBtn ?? closeDoneBtn)?.focus();
  };

  const renderForm = (cfg: SubmitConfig) => {
    showingDone = false;
    turnstileToken = "";
    turnstileWidgetId = null;
    setIntroVisible(true);
    action.innerHTML = `
      <form id="submit-form" class="submit-form" novalidate>
        <div class="sf-kinds" role="radiogroup" aria-label="Art der Einsendung">
          <label class="sf-kind"><input type="radio" name="kind" value="idee" checked /><span>💡 Neue Idee</span></label>
          <label class="sf-kind"><input type="radio" name="kind" value="daten" /><span>📊 Echte Daten</span></label>
        </div>
        <label class="sf-field">
          <span>Kurztitel <em aria-hidden="true">*</em></span>
          <input type="text" name="title" required minlength="5" maxlength="120" placeholder="z. B. Eigene Ampelphase oder Bus 97A bis zum Gymnasium" />
        </label>
        <label class="sf-field">
          <span>Wo genau? <small>(optional)</small></span>
          <input type="text" name="location" maxlength="160" placeholder="z. B. Asperner Heldenplatz, Biberhaufenweg, Siegesplatz" />
        </label>
        <label class="sf-field">
          <span>Beschreibung <em aria-hidden="true">*</em></span>
          <textarea name="details" rows="4" required minlength="15" maxlength="2000" placeholder="Was soll sich ändern oder was haben Sie vor Ort beobachtet / gezählt?"></textarea>
        </label>
        <input type="text" name="website" class="sf-hp" tabindex="-1" autocomplete="off" aria-hidden="true" />
        ${cfg.turnstileSiteKey ? '<div id="sf-turnstile" class="sf-turnstile"></div>' : ""}
        <label class="sf-consent">
          <input type="checkbox" name="consent" required />
          <span>${cfg.publicIssues ? 'Mir ist bewusst, dass mein Beitrag direkt öffentlich auf GitHub erscheint und keine persönlichen Daten (Name, E-Mail, Telefon) enthalten soll. (<a href="impressum/#datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</a>)' : 'Ich bin einverstanden, dass mein Beitrag zur Auswertung gespeichert wird und keine sensiblen persönlichen Daten enthält. (<a href="impressum/#datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</a>)'}</span>
        </label>
        <p id="sf-msg" class="sf-msg" role="status" hidden></p>
        <div class="sf-actions">
          <button type="submit" id="sf-send" class="cta modal-cta">Vorschlag absenden</button>
          ${url ? `<a class="sf-gh-link" href="${url}" target="_blank" rel="noopener noreferrer">Oder direkt auf GitHub →</a>` : ""}
        </div>
      </form>`;
    if (cfg.turnstileSiteKey) {
      const slot = document.getElementById("sf-turnstile");
      if (slot) loadTurnstile(cfg.turnstileSiteKey, slot);
    }
    const form = document.getElementById("submit-form") as HTMLFormElement;
    const msg = document.getElementById("sf-msg") as HTMLParagraphElement;
    const sendBtn = document.getElementById("sf-send") as HTMLButtonElement;
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const kind = fd.get("kind") === "daten" ? "daten" : "idee";
      const title = String(fd.get("title") ?? "").trim();
      const location = String(fd.get("location") ?? "").trim();
      const details = String(fd.get("details") ?? "").trim();
      const website = String(fd.get("website") ?? "");
      const showErr = (text: string) => {
        msg.hidden = false;
        msg.className = "sf-msg err";
        msg.textContent = text;
      };
      if (title.length < 5) {
        showErr("Bitte geben Sie einen kurzen Titel ein (mindestens 5 Zeichen).");
        return;
      }
      if (details.length < 15) {
        showErr("Bitte beschreiben Sie Ihren Beitrag etwas genauer (mindestens 15 Zeichen).");
        return;
      }
      if (!fd.get("consent")) {
        showErr("Bitte bestätigen Sie kurz den Hinweis zur Veröffentlichung auf GitHub.");
        return;
      }
      if (cfg.turnstileSiteKey && !turnstileToken) {
        showErr("Bitte kurz warten, bis die Sicherheitsprüfung abgeschlossen ist.");
        return;
      }
      sendBtn.disabled = true;
      sendBtn.textContent = "Wird gesendet …";
      msg.hidden = true;
      try {
        const res = await fetch("/api/submit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, title, location, details, website, openedAt: modalOpenedAt, turnstileToken }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; issueUrl?: string | null };
        if (!res.ok || !data.ok) {
          showErr(data.error || "Senden fehlgeschlagen. Bitte später erneut versuchen.");
          sendBtn.disabled = false;
          sendBtn.textContent = "Vorschlag absenden";
        } else {
          renderSuccess(cfg, data.issueUrl);
        }
      } catch {
        showErr("Netzwerkfehler beim Senden. Bitte später erneut versuchen.");
        sendBtn.disabled = false;
        sendBtn.textContent = "Vorschlag absenden";
      }
    });
  };

  const probeSubmitApi = async () => {
    if (probed) return;
    probed = true;
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch("/api/submit", { signal: ctrl.signal });
      window.clearTimeout(timer);
      if (!res.ok) return;
      const cfg = (await res.json()) as Partial<SubmitConfig>;
      if (cfg && cfg.enabled) {
        activeCfg = {
          enabled: true,
          turnstileSiteKey: typeof cfg.turnstileSiteKey === "string" ? cfg.turnstileSiteKey : "",
          publicIssues: cfg.publicIssues !== false,
        };
        renderForm(activeCfg);
      }
    } catch {
      // Static hosting (e.g. GitHub Pages): keep clean GitHub Issues button silently
    }
  };

  const closeModal = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    btn.focus();
  };
  btn.addEventListener("click", () => {
    modalOpenedAt = Date.now();
    if (showingDone && activeCfg) renderForm(activeCfg);
    modal.hidden = false;
    closeBtn.focus();
    void probeSubmitApi();
  });
  closeBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (ev) => {
    if (ev.target === modal) closeModal();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !modal.hidden) closeModal();
  });
}
