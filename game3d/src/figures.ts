// The figures section: SUMO's five-seed results (figures.json), today beside the chosen idea. Verdicts follow one rule:
// ranges that overlap are "etwa gleich", otherwise better or worse. Nothing is typed in by hand.
// Close passes are not shown: the count mostly caught cars behind people who had already left their lane, and it
// favoured crossings with an island (sim/wide/README.md, "What a close pass is worth").

import type { Scenario } from "./scenarios";

export interface Range {
  mean: number;
  min: number;
  max: number;
}
export interface FiguresJson {
  seeds: number;
  /** route assignments behind the side-street ranges */
  assignments: number;
  window: [string, string];
  values: Record<string, Range>;
  streets: Record<string, Range>;
  buses: Record<string, Range>;
}

export type Verdict = "better" | "worse" | "same";

/** lower is better; ranges that overlap are no difference */
export function verdict(a: Range, b: Range): Verdict {
  if (a.min <= b.max && b.min <= a.max) return "same";
  return b.mean < a.mean ? "better" : "worse";
}

const nf = (v: number, digits = 0) => v.toLocaleString("de-AT", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const WORD: Record<Verdict, string> = { better: "besser", worse: "schlechter", same: "etwa gleich" };

interface Item {
  key: string;
  title: string;
  unit: string;
  note: (a: FiguresJson, b: FiguresJson) => string;
}

const street = (f: FiguresJson, n: string) => nf(f.streets[n]?.mean ?? 0);

const KIDS: Item[] = [
  { key: "children_shared_green", title: "Kinder, die vor der Schule queren, während abbiegende Autos auch Grünphase haben", unit: "", note: (a, b) => `Gezählt am südlichen Schutzweg der Hauptkreuzung, direkt vor der Schule. Dort queren in der Simulation heute ${nf(a.values.children_school_crossing.mean)} Volksschulkinder pro Morgen${a === b ? "" : `, dann ${nf(b.values.children_school_crossing.mean)}`}. Am Schutzweg über den Siegesplatz fährt schon heute kein Auto, während die Kinder Grünphase haben.` },
  { key: "wait_child", title: "So lange steht ein Kind an der Hauptkreuzung", unit: "s", note: (a, b) => `Wartezeit für den ganzen Weg hinüber, Mittelinsel eingerechnet. Länger als eine Minute warten in der Simulation heute ${nf(a.values.wait_child_over60.mean)} von 100 Kindern${a === b ? "" : `, dann ${b.values.wait_child_over60.max === 0 ? "keines" : b.values.wait_child_over60.mean < 1 ? "weniger als eines" : nf(b.values.wait_child_over60.mean)}`}.` },
  { key: "way_child", title: "So lange ist ein Kind zur Volksschule unterwegs", unit: "s", note: (a, b) => `Gehen und Warten zusammen. ${a === b ? "Gezählt werden nur Kinder, die bei jeder Idee am selben Ort losgehen." : "Verglichen werden nur Kinder, die in beiden Fällen am selben Ort losgehen."}` },
];
const CARS: Item[] = [
  { key: "residential_km", title: "Autokilometer in den Nebenstraßen", unit: "km", note: (a, b) => `${a === b ? `Pro Morgen. Durch die Haberlandtgasse fahren ${street(a, "Haberlandtgasse")} Autos, durch die Benjowskigasse ${street(a, "Benjowskigasse")}.` : `Pro Morgen. Durch die Haberlandtgasse fahren ${street(b, "Haberlandtgasse")} statt ${street(a, "Haberlandtgasse")} Autos, durch die Benjowskigasse ${street(b, "Benjowskigasse")} statt ${street(a, "Benjowskigasse")}.`} Die Spanne stammt aus drei Berechnungen der Fahrwege.` },
  { key: "delay_mean", title: "Zeitverlust pro Autofahrt", unit: "s", note: (a, b) => a === b ? `Verglichen mit freier Fahrt, im ganzen untersuchten Gebiet. Durch die Hauptkreuzung fahren ${nf(a.values.cars_junction.mean)} Autos.` : `Verglichen mit freier Fahrt, im ganzen untersuchten Gebiet. Durch die Hauptkreuzung fahren dabei ${nf(b.values.cars_junction.mean)} statt ${nf(a.values.cars_junction.mean)} Autos.` },
];

/** around the police zebra: what each choice there means for the children who used it */
const ZEBRA: Item[] = [
  { key: "way_home", title: "So lange ist ein Kind unterwegs, das beim Schutzweg wohnt", unit: "s", note: () => "Gehen und Warten zusammen, bis zur Volksschule." },
  { key: "children_langobarden", title: "Kinder, die die Langobardenstraße ohne Ampel queren", unit: "", note: () => "Volksschulkinder pro Morgen, am Schutzweg bei der Kreuzung mit dem Biberhaufenweg." },
];
/** the crossing itself in words: a count there would look more exact than it is */
const words = (s: Scenario) => `<article class="fig words"><h4>Am Biberhaufenweg: ${s.choice ?? "wie heute"}</h4><p class="note">${s.zebra ?? ""}</p></article>`;

/** what an add-on changes against its main idea: sorted by the same rule as the cards, nothing picked by hand */
const CHANGES: [string, (x: string, y: string) => string][] = [
  ["children_shared_green", (x, y) => `Vor der Schule queren ${y} statt ${x} Kinder, während abbiegende Autos auch Grünphase haben.`],
  ["way_child", (x, y) => `Ein Kind ist im Schnitt ${y} statt ${x} Sekunden zur Volksschule unterwegs.`],
  ["way_home", (x, y) => `Kinder, die beim Schutzweg wohnen, sind ${y} statt ${x} Sekunden unterwegs.`],
  ["children_langobarden", (x, y) => `Die Langobardenstraße queren ${y} statt ${x} Kinder ohne Ampel.`],
  ["wait_child", (x, y) => `An der Hauptkreuzung wartet ein Kind ${y} statt ${x} Sekunden.`],
  ["delay_mean", (x, y) => `Autos verlieren ${y} statt ${x} Sekunden pro Fahrt.`],
  ["circle_standing", (x, y) => `Im Kreis steht in ${y} statt ${x} von 100 Sekunden ein Auto.`],
  ["residential_km", (x, y) => `In den Nebenstraßen fahren Autos ${y} statt ${x} Kilometer.`],
];
export interface Base {
  figures: FiguresJson;
  scenario: Scenario;
  today: boolean;
}
export function changes(base: FiguresJson, own: FiguresJson): Record<"better" | "worse", string[]> {
  const out = { better: [] as string[], worse: [] as string[] };
  for (const [key, say] of CHANGES) {
    const [x, y] = [base.values[key], own.values[key]];
    const v = x && y ? verdict(x, y) : "same";
    if (v !== "same") out[v].push(say(nf(x.mean), nf(y.mean)));
  }
  for (const [v, word] of [["better", "schneller"], ["worse", "langsamer"]] as const) {
    const lines = Object.keys(base.buses).filter((l) => own.buses[l] && verdict(base.buses[l], own.buses[l]) === v);
    if (lines.length) out[v].push(`Busse kommen ${word} durch das Gebiet: ${lines.join(", ")}.`);
  }
  return out;
}
function trade(today: FiguresJson, own: FiguresJson, base: Base, s: Scenario): string {
  const c = changes(base.figures, own);
  const km = [today, base.figures, own].map((f) => f.values.residential_km);
  if (verdict(km[0], km[2]) === "worse" && verdict(km[1], km[2]) === "same") c.worse.push(`In den Nebenstraßen bleiben es viel mehr Autokilometer als heute: ${nf(km[2].mean)} statt ${nf(km[0].mean)}.`);
  if (s.limit) c.worse.push(s.limit);
  const list = (x: string[]) => `<ul>${x.map((t) => `<li>${t}</li>`).join("")}</ul>`;
  const baseDesc = base.today
    ? "heute"
    : base.scenario.baseCompareLabel ??
      (base.scenario.id === "k4a_kreisverkehr_school_rush"
        ? "dem kleinen Kreisverkehr und der Polizei am Schutzweg"
        : `${base.scenario.label} und der Polizei am Schutzweg`);
  return `<div class="trade"><h3 class="group">${base.scenario.addonGroupLabel ?? "Am Biberhaufenweg"}: ${s.choice}</h3><p>Verglichen mit ${baseDesc}. Was etwa gleich bleibt, steht hier nicht.</p>
    <div class="cols"><div class="gain"><h4>Was besser wird</h4>${list(c.better)}</div><div class="price"><h4>Was es kostet und was offen ist</h4>${list(c.worse)}</div></div></div>`;
}

/** time with a car standing in the circle: nothing to compare with today */
const circleCard = (f: FiguresJson, label: string): string => {
  const r = f.values.circle_standing;
  return `<article class="fig" data-key="circle_standing"><h4>So oft steht ein Auto im Kreis</h4><div class="pair"><div class="num idea">${label}<b>${nf(r.mean)}<small>%</small></b>${nf(r.min)} bis ${nf(r.max)}</div></div><p class="note">Anteil der Zeit, in der mindestens ein Auto im Kreis steht. Heute gibt es keinen Kreis, deshalb fehlt der Vergleich.</p></article>`;
};

function card(it: Item, a: FiguresJson, b: FiguresJson | null, label: string): string {
  const x = a.values[it.key];
  const y = b?.values[it.key];
  const top = Math.max(x.max, y?.max ?? 0) * 1.04 || 1;
  const bar = (r: Range, cls: string) => `<div class="bar ${cls}"><i style="width:${(100 * r.mean) / top}%"></i><u style="left:${(100 * r.min) / top}%;width:${(100 * (r.max - r.min)) / top}%"></u></div>`;
  const num = (r: Range, name: string, cls: string) => `<div class="num ${cls}">${name}<b>${nf(r.mean)}${it.unit ? `<small>${it.unit}</small>` : ""}</b>${nf(r.min)} bis ${nf(r.max)}</div>`;
  const v = y ? verdict(x, y) : null;
  return `<article class="fig" data-key="${it.key}">${v ? `<p class="verdict ${v}">${WORD[v]}</p>` : ""}<h4>${it.title}</h4>
    <div class="pair">${num(x, "Heute", "")}${y ? num(y, label, "idea") : ""}</div>
    <div class="bars">${bar(x, "today")}${y ? bar(y, "idea") : ""}</div><p class="note">${it.note(a, b ?? a)}</p></article>`;
}

function buses(a: FiguresJson, b: FiguresJson | null, label: string): string {
  const min = (r: Range) => `${nf(r.mean / 60, 1)} min <small>(${nf(r.min / 60, 1)} bis ${nf(r.max / 60, 1)})</small>`;
  const rows = Object.keys(a.buses).map((l) => {
    const y = b?.buses[l];
    const v = y ? verdict(a.buses[l], y) : null;
    return `<tr><td><b>${l}</b></td><td>${min(a.buses[l])}</td>${y ? `<td>${min(y)}</td><td><span class="verdict ${v}">${WORD[v!].replace("besser", "schneller").replace("schlechter", "langsamer")}</span></td>` : ""}</tr>`;
  });
  return `<h3 class="group">Busse: Fahrzeit durch das Gebiet</h3><div class="tablewrap"><table class="plain"><tr><th>Linie</th><th>Heute</th>${b ? `<th>${label}</th><th>Vergleich</th>` : ""}</tr>${rows.join("")}</table></div>`;
}

export function showFiguresPending(s: Scenario): void {
  const $ = (id: string) => document.getElementById(id)!;
  const kind = s.base ? "dieser Erweiterung" : "dieser Idee";
  const alt = s.base ? "die Hauptvariante oder eine andere Idee" : "eine andere Idee";
  $("fig-title").textContent = `${s.label}: Zahlen werden noch gerechnet`;
  $("fig-lead").innerHTML = `<strong>Die 3D-Ansicht ${kind} läuft bereits; die fünffache Simulation der Zahlen wird noch gerechnet.</strong> Wählen Sie oben ${alt}, um verglichene Zahlen zu sehen.`;
  $("figures").innerHTML = s.limit ? `<div class="weak"><p><strong>Was schon jetzt offen ist:</strong> ${s.limit}</p></div>` : "";
}

export function showFigures(today: FiguresJson, idea: FiguresJson | null, s: Scenario, base: Base | null = null): void {
  const $ = (id: string) => document.getElementById(id)!;
  const a = today.values;
  const b = idea?.values;
  if (b) {
    const own = verdict(a.children_shared_green, b.children_shared_green);
    const wait = verdict(a.wait_child, b.wait_child);
    const side = verdict(a.residential_km, b.residential_km);
    $("fig-title").textContent =
      own === "better" && wait === "better" && side === "worse"
        ? "Eigene Grünphase vor der Schule und kürzeres Warten, aber mehr Autos in den Nebenstraßen"
        : own !== "better" && verdict(a.delay_mean, b.delay_mean) === "better" && verdict(a.way_child, b.way_child) === "worse"
          ? "Autos verlieren weniger Zeit, aber Kinder sind länger unterwegs"
          : `${s.label}: Grünphase vor der Schule ${WORD[own]}, Warten ${WORD[wait]}, Nebenstraßen ${WORD[side]}`;
    const more = (100 * (b.residential_km.mean - a.residential_km.mean)) / a.residential_km.mean;
    $("fig-lead").innerHTML =
      `<strong>${own === "better" && b.children_shared_green.max === 0 ? "Vor der Schule haben abbiegende Autos Rot, während die Kinder queren." : `Vor der Schule queren ${nf(b.children_shared_green.mean)} statt ${nf(a.children_shared_green.mean)} Kinder, während abbiegende Autos auch Grünphase haben.`}</strong> ` +
      `An der Hauptkreuzung warten sie ${nf(b.wait_child.mean)} statt ${nf(a.wait_child.mean)} Sekunden. ` +
      (side === "same" ? "In den Nebenstraßen fahren etwa gleich viele Autos." : `In den Nebenstraßen ${more > 0 ? "steigen" : "sinken"} die Autokilometer dafür um ${nf(Math.abs(more))} Prozent.`);
  } else {
    $("fig-title").textContent = "Vor der Schule haben Kinder und abbiegende Autos gleichzeitig Grünphase";
    $("fig-lead").innerHTML = `<strong>Das wurde am 18. Dezember 2026 vor Ort beobachtet.</strong> Die Autos kommen aus dem Nordwesten und müssen den Menschen am Schutzweg Vorrang geben. Dass die Fußgängerampel Grün zeigt, sehen die Lenkerinnen und Lenker aber kaum: Mehrere Masten verdecken sie. Wählen Sie oben eine Idee, um sie mit heute zu vergleichen.`;
  }
  const isOwnGreen = s.id === "today_eigenes_gruen_school_rush" || s.base === "today_eigenes_gruen_school_rush";
  const ownGreen = b && !isOwnGreen && verdict(a.children_shared_green, b.children_shared_green) === "better"
    ? `<div class="aside"><p><strong>Eine eigene Grünphase braucht keinen Umbau.</strong> Die Idee „Eigene Grünphase für Kinder“ bringt sie auch an die heutige Kreuzung — wählen Sie sie oben zum Vergleich.</p></div>`
    : "";
  const circle = b?.circle_standing
    ? base
      ? `<p>Auch im Kreis selbst staut es sich noch, vor allem vor der Ausfahrt im Nordwesten. Dort hält die Ampel am Schutzweg die Autos auf. In einem ersten Versuch half eine Ampel, die für Menschen nur auf Knopfdruck Grün zeigt.</p>`
      : s.id === "k4a_kreisverkehr_school_rush"
        ? `<p>Auch im Kreis selbst staut es sich. Die Ausfahrt im Südwesten ist oft blockiert, weil dort die Ampel Rot zeigt oder der Stau vom Schutzweg mit Polizei zurückreicht. Zwei Lösungen für diesen Schutzweg sind schon simuliert: Wählen Sie sie ganz oben bei „Dazu: Schutzweg Biberhaufenweg“. Im Nordwesten hält die Ampel am Schutzweg die Autos auf. In einem ersten Versuch half dort eine Ampel, die für Menschen nur auf Knopfdruck Grün zeigt.</p>`
        : `<p>Auch im Kreis selbst kann es sich vor den Ampeln an den Ausfahrten stauen. Die Kennzahl oben zeigt, wie oft mindestens ein Auto im Kreis steht.</p>`
    : "";
  const weak = b && verdict(a.residential_km, b.residential_km) === "worse"
    ? `<div class="weak"><p><strong>Das ist die nächste Aufgabe:</strong> Die Idee drängt Autos in die Nebenstraßen. Durchfahrtssperren könnten helfen. Mit dieser Idee sind sie noch nicht simuliert.</p>${circle}</div>`
    : "";
  $("figures").innerHTML =
    `${idea && base ? trade(today, idea, base, s) : ""}<h3 class="group">Für die Kinder</h3><div class="figs">${KIDS.map((i) => card(i, today, idea, s.label)).join("")}</div>${ownGreen}` +
    `<h3 class="group">Rund um den Schutzweg am Biberhaufenweg</h3><div class="figs">${ZEBRA.map((i) => card(i, today, idea, s.label)).join("")}${words(s)}</div>` +
    `<h3 class="group">Für den Verkehr</h3><div class="figs">${CARS.map((i) => card(i, today, idea, s.label)).join("")}${b?.circle_standing ? circleCard(idea!, s.label) : ""}</div>${weak}${buses(today, idea, s.label)}<p style="height:30px"></p>`;
  $("method-text").innerHTML = `<ul>
    <li>Gezählt wird von ${today.window[0]} bis ${today.window[1]} Uhr in ${today.seeds} Simulationsläufen mit demselben Verkehr. Die große Zahl ist der Mittelwert, die Spanne zeigt den kleinsten und den größten Lauf.</li>
    <li>Überschneiden sich die Spannen, steht „etwa gleich“.</li>
    <li>In allen Läufen einer Variante fahren die Autos fast dieselben Wege. Für die Nebenstraßen sagt der Vergleich dieser Läufe deshalb wenig. Dort zeigt die Spanne ${today.assignments} Berechnungen, in denen die Autos ihre Wege jeweils neu gewählt haben.</li>
    <li><strong>Unfälle und Beinahe-Kontakte zeigen wir nicht.</strong> Die Simulation kann sie nicht zeigen, denn in ihr halten sich alle an die Regeln.</li>
    <li>Die Grünphasen der Hauptkreuzung und der Kreuzung an der Löwenschule wurden am 18. Dezember 2026 morgens von Hand gemessen, über wenige Umläufe. Die Simulation rechnet mit einem festen Umlauf von 135 Sekunden an der Hauptkreuzung, gemessen wurden 122 und 147 Sekunden. Vor Ort bestätigt ist: Am Siegesplatz gehen Menschen, während dort kein Auto quert. Wie lange diese Grünphase dauert, ist noch eine Annahme, ebenso die Grünphase am Schutzweg im Nordwesten und ein Tastendruck in jedem Umlauf.</li>
    <li>Verkehrsmengen und Wege der Kinder sind zum Teil Annahmen. Größe, Ampeln und Bushalt des Kreisverkehrs sind ebenfalls Annahmen und noch keine Planung. Das gilt auch für Ampel und Mittelinsel am Biberhaufenweg.</li>
    <li>In der Simulation sehen alle Lenkerinnen und Lenker die Menschen und halten sich an den Vorrang. Dass Masten die Fußgängerampel am Schutzweg vor der Schule verdecken, ist in den Zahlen nicht enthalten.</li>
    <li>Rund um die Löwenschule ist in der Simulation zu wenig Verkehr: Vor Ort reichte der Stau auf der Langobardenstraße am 18. Dezember 2026 kurz vor acht Uhr mindestens etwa 150 Meter zurück, in der Simulation höchstens etwa 70 Meter. Für diese Kreuzung zeigen wir deshalb keine Zahlen.</li>
    <li>Die Autofahrerinnen und Autofahrer wählen in der Simulation ihren Weg neu. Deshalb verlagert sich ein Teil des Verkehrs.</li>
    <li>In der Simulation bleiben vereinzelt Fahrzeuge hängen und werden versetzt: heute ${nf(a.teleports.mean, 1)} pro Morgen${b ? `, mit der Idee ${nf(b.teleports.mean, 1)}` : ""}${a.bus_teleports.max > 0 || (b && b.bus_teleports.max > 0) ? ". Darunter war auch ein Bus" : ""}. In einem Lauf für heute blockierten zwei Menschen einander an einer engen Gehsteigecke über drei Minuten lang.</li>
    <li>Die 3D-Animation rechnet im Browser und ist vereinfacht. Sie liefert keine dieser Zahlen. Sie zeigt 07:40 bis 08:00 Uhr und beginnt dann von vorn. In ihr staut es sich weniger als in der genauen Simulation, vor allem beim Kreisverkehr. Für den Vergleich zählen deshalb nur die Zahlen oben.</li></ul>`;
}
