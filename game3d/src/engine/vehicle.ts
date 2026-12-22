import type { CfParams } from "./carFollow";
import type { BusStop, Edge, Lane, Link, Seg } from "./network";
import type { VTypeJson } from "./types";

/** Render categories (InstancedMesh per category). */
export const CAT = { car: 0, truck: 1, bus: 2, bus18: 3, tram: 4, bicycle: 5 } as const;

export interface PendingStop {
  stop: BusStop;
  dur: number;
  state: 0 | 1 | 2; // 0 pending, 1 stopped, 2 done or skipped
  until: number;
}

export class Vehicle {
  // identity and type
  readonly length: number;
  readonly minGap: number;
  readonly cf: CfParams;
  readonly maxSpeed: number;
  readonly clsBit: number;
  readonly cat: number;
  // route
  ri = 0; // route index of the last normal lane (next lane on a link is ri + 1)
  // state
  seg!: Seg;
  pos = 0;
  speed = 0;
  vNext = 0;
  trail: { seg: Seg; off: number }[] = [];
  plannedLink: Link | null = null;
  inserted = false;
  departActual = -1;
  arrival = -1;
  timeLoss = 0;
  waiting = 0;
  stops: PendingStop[];
  // lane changing
  best = new Map<number, number>(); // lane idx -> continuation (m) from the lane start along the route
  bestRi = -1;
  lcGain = 0;
  lcGainDir = 0;
  coopLeader: Vehicle | null = null;
  coopUntil = -1;
  blockLeader: Vehicle | null = null;
  forceLane: Lane | null = null;
  lcWish: Lane | null = null; // lane it wanted but could not enter (last step)
  lcWishT = -1;
  lcFrozen = false;
  // controllers (TraCI setSpeed equivalent): speed cap while set
  hold: number | null = null;
  holdBy = 0; // bit set of controllers holding (1 merge courtesy, 2 right-turn queue, 4 stop departure)
  blinkLeft = false;
  teleports = 0;
  why = ""; // binding constraint of the last plan (debugging and the info panel)
  /** render-only: body type and colour (cars, trucks) or line index (buses), fixed at insertion */
  look = 0;
  line: string | null = null;

  constructor(
    readonly uid: number,
    readonly id: string,
    readonly typeId: string,
    readonly vt: VTypeJson,
    readonly route: Edge[],
    readonly sf: number,
    readonly departSched: number,
    readonly departLane: string,
    readonly departSpeed: string,
    stops: PendingStop[],
    clsBit: number,
  ) {
    this.length = vt.length;
    this.minGap = vt.minGap;
    this.cf = { accel: vt.accel, decel: vt.decel, emergencyDecel: vt.emergencyDecel, tau: vt.tau, sigma: vt.sigma };
    this.maxSpeed = vt.maxSpeed;
    this.clsBit = clsBit;
    this.stops = stops;
    this.cat =
      vt.vClass === "bicycle"
        ? CAT.bicycle
        : vt.vClass === "tram"
        ? CAT.tram
        : vt.vClass === "bus"
          ? vt.length >= 15
            ? CAT.bus18
            : CAT.bus
          : vt.vClass === "truck"
            ? CAT.truck
            : CAT.car;
  }

  get back(): number {
    return this.pos - this.length;
  }

  /** speed allowed on a segment for this vehicle (lane speed times speed factor, capped by the vType) */
  allowed(seg: Seg): number {
    return Math.min(seg.speed * this.sf, this.maxSpeed);
  }

  nextStop(): PendingStop | null {
    for (const s of this.stops) if (s.state !== 2) return s;
    return null;
  }

  isStopped(): boolean {
    const s = this.nextStop();
    return s !== null && s.state === 1;
  }

  remainingRouteHas(edgeId: string): boolean {
    for (let k = this.ri; k < this.route.length; k++) if (this.route[k].id === edgeId) return true;
    return false;
  }
}
