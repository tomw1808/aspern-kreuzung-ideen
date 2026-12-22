// Fixed-time traffic lights from SUMO tlLogic programmes, with phase edits that apply from the next cycle.

import type { NetTlsJson, PhaseJson } from "./types";

export interface PhaseLogEntry {
  t: number; // simulation time the phase started
  phase: number;
  cycle: number; // cycle counter (0 = first cycle)
  duration: number; // planned duration when it started
}

export class Signal {
  readonly id: string;
  readonly programId: string;
  phases: PhaseJson[];
  private pending: number[] | null = null;
  phase = 0;
  elapsed = 0;
  cycle = 0;
  readonly log: PhaseLogEntry[] = [];
  keepLog: boolean;
  /** time each link index last switched to green (G or g); -Infinity while not green */
  greenSince: number[];

  constructor(json: NetTlsJson, keepLog = false) {
    this.id = json.id;
    this.programId = json.active;
    const prog = json.programs[json.active];
    this.phases = prog.phases.map((p) => ({ ...p }));
    this.keepLog = keepLog;
    // offsets are 0 in every exported programme; a non-zero offset shifts the start within the cycle
    let shift = ((prog.offset % this.cycleTime()) + this.cycleTime()) % this.cycleTime();
    while (shift > 0 && shift >= this.phases[this.phase].d) {
      shift -= this.phases[this.phase].d;
      this.phase = (this.phase + 1) % this.phases.length;
    }
    this.elapsed = shift;
    this.greenSince = Array.from(this.phases[this.phase].s, (c) => (isGreen(c) ? -1e9 : Number.NEGATIVE_INFINITY));
    if (this.keepLog) this.log.push({ t: 0, phase: this.phase, cycle: 0, duration: this.phases[this.phase].d });
  }

  cycleTime(): number {
    return this.phases.reduce((s, p) => s + p.d, 0);
  }

  /** current state character for a link index of this light */
  state(linkIndex: number): string {
    return this.phases[this.phase].s[linkIndex] ?? "O";
  }

  stateString(): string {
    return this.phases[this.phase].s;
  }

  /** seconds until the current phase ends */
  remaining(): number {
    return this.phases[this.phase].d - this.elapsed;
  }

  /** Schedule new phase durations (same number of phases); they take effect when the next cycle starts. */
  setDurations(durations: number[]): void {
    if (durations.length !== this.phases.length) throw new Error(`${this.id}: expected ${this.phases.length} durations`);
    if (durations.some((d) => !(d >= 1) || !Number.isFinite(d))) throw new Error(`${this.id}: durations must be >= 1 s`);
    this.pending = durations.slice();
  }

  pendingDurations(): number[] | null {
    return this.pending ? this.pending.slice() : null;
  }

  advance(dt: number, now: number): void {
    this.elapsed += dt;
    // a phase ends when its full duration has elapsed (small epsilon against float drift)
    while (this.elapsed >= this.phases[this.phase].d - 1e-9) {
      this.elapsed -= this.phases[this.phase].d;
      this.phase += 1;
      if (this.phase >= this.phases.length) {
        this.phase = 0;
        this.cycle += 1;
        if (this.pending) {
          this.pending.forEach((d, i) => (this.phases[i].d = d));
          this.pending = null;
        }
      }
      const st = this.phases[this.phase].s;
      for (let i = 0; i < st.length; i++) {
        const g = isGreen(st[i]);
        if (g && this.greenSince[i] === Number.NEGATIVE_INFINITY) this.greenSince[i] = now - this.elapsed;
        else if (!g) this.greenSince[i] = Number.NEGATIVE_INFINITY;
      }
      if (this.keepLog) {
        this.log.push({ t: now - this.elapsed, phase: this.phase, cycle: this.cycle, duration: this.phases[this.phase].d });
        if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
      }
    }
  }
}

export function isGreen(c: string): boolean {
  return c === "G" || c === "g";
}

/** Red-like states: the vehicle must stop (r red, u red-yellow, s is a stop sign and handled elsewhere). */
export function isRed(c: string): boolean {
  return c === "r" || c === "u";
}

export function isYellow(c: string): boolean {
  return c === "y" || c === "Y";
}

/** States in which a vehicle has priority (needs not check foes in the request table). */
export function isMajor(c: string): boolean {
  return c === "G" || c === "M" || c === "O";
}
