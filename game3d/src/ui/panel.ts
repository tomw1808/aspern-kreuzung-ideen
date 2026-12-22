// "Signale" panel: phases of the main junction's programme with editable durations (effective next cycle).

import type { NetTlsJson } from "../engine/types";
import type { SignalInfo } from "../engine/worker";
import { lampColor } from "./scene";

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export class SignalPanel {
  private inputs: HTMLInputElement[] = [];
  private rows: HTMLTableRowElement[] = [];
  private base: number[] = [];
  private info: SignalInfo | null = null;
  private table: HTMLTableElement;
  private cycleEl: HTMLElement;
  private msgEl: HTMLElement;
  private tls!: NetTlsJson;
  private onApply!: (durations: number[]) => void;

  constructor(
    tls: NetTlsJson,
    private clock: (t: number) => string,
    onApply: (durations: number[]) => void,
  ) {
    this.table = document.getElementById("sig-table") as HTMLTableElement;
    this.cycleEl = document.getElementById("sig-cycle")!;
    this.msgEl = document.getElementById("sig-msg")!;
    document.getElementById("btn-apply")!.addEventListener("click", () => this.apply());
    document.getElementById("btn-reset")!.addEventListener("click", () => {
      this.inputs.forEach((inp, i) => {
        inp.value = String(this.base[i]);
        inp.classList.remove("changed");
      });
      this.apply();
    });
    this.setProgram(tls, onApply);
  }

  /** Rebuild the phase table for another scenario's main signal without duplicating rows or button listeners. */
  setProgram(tls: NetTlsJson, onApply: (durations: number[]) => void): void {
    this.tls = tls;
    this.onApply = onApply;
    const prog = tls.programs[tls.active];
    this.base = prog.phases.map((p) => p.d);
    this.info = null;
    this.inputs = [];
    this.rows = [];
    this.table.innerHTML = "";
    this.cycleEl.textContent = "";
    this.msgEl.textContent = "";
    this.build();
  }

  private label(i: number): string {
    return (this.tls.labels[String(i)] ?? []).join(", ") || `Signal ${i + 1}`;
  }

  private build(): void {
    const prog = this.tls.programs[this.tls.active];
    const nLinks = prog.phases[0].s.length;
    const head = document.createElement("tr");
    head.innerHTML = "<th>Phase</th><th>Dauer (s)</th><th>Signalgruppen 1–" + nLinks + "</th><th></th>";
    this.table.appendChild(head);
    prog.phases.forEach((ph, k) => {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = String(k + 1);
      const tdDur = document.createElement("td");
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = "1";
      inp.max = "300";
      inp.step = "1";
      inp.value = String(ph.d);
      inp.setAttribute("aria-label", `Dauer Phase ${k + 1} in Sekunden`);
      inp.dataset.phase = String(k);
      inp.addEventListener("input", () => inp.classList.toggle("changed", Number(inp.value) !== (this.info?.durations[k] ?? ph.d)));
      tdDur.appendChild(inp);
      const tdChips = document.createElement("td");
      const chips = document.createElement("div");
      chips.className = "chips";
      for (let i = 0; i < ph.s.length; i++) {
        const c = document.createElement("span");
        c.className = "chip";
        c.style.background = hex(lampColor(ph.s[i]));
        c.textContent = String(i + 1);
        c.title = `${i + 1}: ${this.label(i)} – ${stateWord(ph.s[i])}`;
        chips.appendChild(c);
      }
      tdChips.appendChild(chips);
      const tdNow = document.createElement("td");
      tdNow.className = "now";
      tr.append(tdName, tdDur, tdChips, tdNow);
      this.table.appendChild(tr);
      this.inputs.push(inp);
      this.rows.push(tr);
    });
    const legend = document.getElementById("sig-legend")!;
    const groups = new Map<string, number[]>();
    for (let i = 0; i < nLinks; i++) {
      const l = this.label(i);
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l)!.push(i + 1);
    }
    legend.innerHTML =
      "<b>Signalgruppen:</b> " +
      [...groups.entries()].map(([l, ids]) => `${ids.join(", ")} = ${l}`).join(" · ") +
      "<br><b>Farben:</b> grün = Grünphase, dunkelgrün = Grünphase, aber Vorrang beachten, gelb = Gelb, rot = Rot.";
  }

  private apply(): void {
    const d = this.inputs.map((inp) => Math.round(Number(inp.value)));
    if (d.some((x) => !(x >= 1 && x <= 300))) {
      this.msgEl.textContent = "Bitte nur Dauern zwischen 1 und 300 Sekunden eingeben.";
      return;
    }
    this.onApply(d);
    if (this.info) {
      const rest = this.info.durations.slice(this.info.phase).reduce((a, b) => a + b, 0) - this.info.elapsed;
      const at = this.lastTime + rest;
      this.msgEl.textContent = `Gespeichert. Gilt ab dem nächsten Umlauf (Beginn um ${this.clock(at)}).`;
    }
  }

  private lastTime = 0;

  update(info: SignalInfo, time: number): void {
    this.info = info;
    this.lastTime = time;
    const cycle = info.durations.reduce((a, b) => a + b, 0);
    const pend = info.pending ? info.pending.reduce((a, b) => a + b, 0) : null;
    const remaining = Math.max(0, info.durations[info.phase] - info.elapsed);
    this.cycleEl.textContent =
      `Umlauf ${cycle} s · Phase ${info.phase + 1} läuft noch ${Math.ceil(remaining)} s` +
      (pend !== null ? ` · ab dem nächsten Umlauf ${pend} s` : "");
    this.rows.forEach((tr, k) => {
      tr.classList.toggle("current", k === info.phase);
      (tr.querySelector(".now") as HTMLElement).textContent = k === info.phase ? `▶ ${Math.ceil(remaining)} s` : "";
    });
    if (!info.pending) {
      // after the change took effect the inputs show the running programme
      this.inputs.forEach((inp, k) => {
        if (document.activeElement !== inp && !inp.classList.contains("changed")) inp.value = String(info.durations[k]);
        if (Number(inp.value) === info.durations[k]) inp.classList.remove("changed");
      });
    }
  }
}

function stateWord(c: string): string {
  if (c === "G") return "Grünphase";
  if (c === "g") return "Grünphase, Vorrang beachten";
  if (c === "y" || c === "Y") return "Gelb";
  if (c === "u") return "Rot-Gelb";
  if (c === "r") return "Rot";
  return "aus";
}
