// One simulated scenario at work: its traffic engine (a worker), its frames and its layer on the stage.

import type { FromWorker, SignalInfo, ToWorker } from "./engine/worker";
import type { MeasureJson, NetworkJson } from "./engine/types";
import { getJson, type Scenario } from "./scenarios";
import { ScenarioView, type Frame } from "./ui/scene";
import type { CityJson } from "./world/buildings";
import type { DressingJson } from "./world/dressing";
import type { GroundJson } from "./world/ground";
import { getSeason, type Season } from "./world/season";
import type { Stage } from "./world/stage";

export class Runtime {
  time = 0;
  main: SignalInfo | null = null;
  counts = { running: 0, arrived: 0, stuck: 0 };
  stoppedAtStops: string[] = [];
  signalEntries = { green: 0, yellow: 0, red: 0, unwarned: 0 };
  redStanding = 0;
  curr: Frame | null = null;
  running = false;
  onFrame: (() => void) | null = null;
  private prev: Frame | null = null;
  private speed = 1;
  private lastDrawnCurr: Frame | null = null;
  private lastDrawnAlpha = -1;
  private lastDrawnSeason: Season | null = null;
  private waiting: { t: number; done: () => void }[] = [];

  private constructor(
    readonly scenario: Scenario,
    readonly net: NetworkJson,
    readonly measure: MeasureJson,
    readonly view: ScenarioView,
    private worker: Worker,
  ) {}

  static async load(s: Scenario, stage: Stage, city: CityJson, dataRoot: string): Promise<Runtime> {
    const base = `${dataRoot}${s.data}`;
    // the engine starts loading at once; picture and engine share the browser's cache
    const worker = new Worker(new URL("./engine/worker.ts", import.meta.url), { type: "module" });
    const ready = new Promise<{ lines: string[] }>((resolve, reject) => {
      worker.onmessage = (ev: MessageEvent<FromWorker>) => {
        if (ev.data.type === "ready") resolve(ev.data);
        else if (ev.data.type === "error") reject(new Error(ev.data.message));
      };
    });
    worker.postMessage({ type: "init", base } satisfies ToWorker);
    const [net, measure, ground, dressing] = await Promise.all([
      getJson<NetworkJson>(`${base}/network.json`),
      getJson<MeasureJson>(`${base}/measure.json`),
      getJson<GroundJson>(`${base}/ground.json`),
      s.dressing ? getJson<DressingJson>(`${base}/dressing.json`) : Promise.resolve(null),
    ]);
    const view = new ScenarioView(stage, net, ground, city, dressing);
    // trees may not hide the crossings around the junction
    const [ox, oy] = stage.origin;
    view.watch([
      ...net.junctions.flatMap((j) => j.crossings).flatMap((c): [number, number][] => [0, 0.5, 1].map((f) => [c.sh[0] + (c.sh[c.sh.length - 2] - c.sh[0]) * f, c.sh[1] + (c.sh[c.sh.length - 1] - c.sh[1]) * f])).filter(([x, y]) => Math.hypot(x - ox, y - oy) < 62),
      [952.4, 622.4], // the lion monument
      [966, 556], // the school's front
      ...[0, 1, 2, 3, 4, 5].map((k): [number, number] => [979 + 14 * Math.cos(k * 1.047), 602 + 14 * Math.sin(k * 1.047)]), // the middle of the junction
    ]);
    const { lines } = await ready;
    view.setLines(lines);
    const r = new Runtime(s, net, measure, view, worker);
    worker.onmessage = (ev: MessageEvent<FromWorker>) => r.receive(ev.data);
    return r;
  }

  send(m: ToWorker): void {
    if (m.type === "speed") this.speed = m.speed;
    this.worker.postMessage(m);
  }

  private receive(m: FromWorker): void {
    if (m.type === "error") {
      console.error(m.message);
      return;
    }
    if (m.type !== "frame") return;
    this.prev = this.curr && m.time - this.curr.time > 0 && m.time - this.curr.time < 10 ? this.curr : null;
    this.curr = { time: m.time, n: m.n, buf: m.buf, sec: m.sec, nSec: m.nSec, peds: m.peds, nPeds: m.nPeds, at: performance.now() };
    this.time = m.time;
    this.main = m.main;
    this.counts = { running: m.running, arrived: m.arrived, stuck: m.stuck };
    this.stoppedAtStops = m.stoppedAtStops;
    this.signalEntries = m.signalEntries;
    this.redStanding = m.redStanding;
    this.view.setSignals(m.states);
    this.waiting = this.waiting.filter((w) => {
      if (m.time < w.t - 1e-6) return true;
      w.done();
      return false;
    });
    this.onFrame?.();
  }

  run(on: boolean): void {
    if (this.running === on) return;
    this.running = on;
    this.send({ type: "run", running: on });
  }

  /** run ahead to a time; a time in the past starts the morning again */
  seek(t: number): Promise<number> {
    if (Math.abs(t - this.time) < 1e-6 && this.curr) return Promise.resolve(this.time);
    const back = t < this.time;
    return new Promise((resolve) => {
      const done = () => resolve(this.time);
      if (back) {
        // frames still on their way belong to the old run
        this.time = -1;
        const first = this.waiting;
        this.waiting = [];
        for (const w of first) w.done();
        const old = this.receive.bind(this);
        this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
          if (ev.data.type === "frame" && Math.abs(ev.data.time - t) > 1) return;
          this.worker.onmessage = (e: MessageEvent<FromWorker>) => old(e.data);
          this.waiting.push({ t, done });
          old(ev.data);
        };
        this.send({ type: "restart", time: t });
        return;
      }
      this.waiting.push({ t, done });
      this.send({ type: "seek", time: t });
    });
  }

  /** place vehicles and people between the last two frames */
  draw(): void {
    if (!this.curr) return;
    let alpha = 1;
    if (this.prev && this.running) {
      const stepMs = Math.max(50, ((this.curr.time - this.prev.time) * 1000) / Math.max(0.1, this.speed));
      alpha = Math.min(1, (performance.now() - this.curr.at) / stepMs);
    }
    const season = getSeason();
    if (!this.running && alpha >= 1 && this.lastDrawnCurr === this.curr && this.lastDrawnAlpha >= 1 && this.lastDrawnSeason === season) {
      return;
    }
    this.lastDrawnCurr = this.curr;
    this.lastDrawnAlpha = alpha;
    this.lastDrawnSeason = season;
    this.view.setVehicles(this.prev, this.curr, alpha);
    this.view.setPeople(this.prev, this.curr, alpha);
  }

  /** stop worker and free GPU buffers when evicted from the scenario LRU cache */
  dispose(): void {
    this.running = false;
    this.onFrame = null;
    const pending = this.waiting;
    this.waiting = [];
    for (const w of pending) w.done();
    this.worker.terminate();
    this.view.dispose();
  }
}
