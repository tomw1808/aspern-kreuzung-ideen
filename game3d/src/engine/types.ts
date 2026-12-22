// Shapes of the JSON files written by tools/export.py (see game3d/README.md).

export interface NetLaneJson {
  id: string;
  k: "n" | "i"; // normal or junction-internal lane
  len: number;
  spd: number;
  w: number;
  cls: number; // allowed vehicle classes as bits (meta.classes)
  sh: number[]; // flat [x0, y0, x1, y1, ...] in SUMO network coordinates (m)
  e?: number; // edge index (normal lanes)
  i?: number; // lane index within its edge (0 = rightmost)
}

export interface NetEdgeJson {
  id: string;
  name: string;
  type: string;
  from: string;
  to: string;
  lanes: number[];
  ring?: boolean; // circulating lane of a roundabout
}

export interface NetLinkJson {
  from: number; // lane index
  to: number; // lane index
  via: number[]; // internal lanes, in driving order
  j: number; // junction index
  ji: number; // link index in the junction's right-of-way table (<request index>)
  tl: string | null;
  tli: number; // link index in the traffic light's state string
  dir: string;
  st: string; // SUMO connection state (M, m, =, s, w, Z, o, O ...)
  kc: 0 | 1; // keepClear
  cls: number;
  wa?: { wa: string; d: number; near: string[] }[]; // walkingareas a bicycle path runs over: id and position along the link
  off?: number; // against the lane's painted arrow (against_arrow.json): cars use it, the painted arrow leaves it out
  cw?: number; // SUMO internal junction (request cont="1"): wait position along the link
}

export interface NetCrossingJson {
  id: string;
  ji: number;
  tl: string | null;
  tli: number;
  w: number;
  len: number;
  sh: number[];
  over: string[];
  ends?: string[]; // walkingareas at both ends
  mark?: "zebra" | "dots" | "none"; // how it is painted on the map
}

export interface NetJunctionJson {
  id: string;
  type: string;
  x: number;
  y: number;
  sh: number[];
  resp: string[]; // <request response=...> per junction link index
  foes: string[]; // <request foes=...> per junction link index
  crossings: NetCrossingJson[];
  walkingareas?: { id: string; sh: number[] }[];
}

export interface PhaseJson {
  d: number;
  s: string;
}

export interface ProgramJson {
  offset: number;
  type: string;
  phases: PhaseJson[];
}

export interface NetTlsJson {
  id: string;
  active: string;
  programs: Record<string, ProgramJson>;
  labels: Record<string, string[]>;
  junction: number | null;
  officer?: boolean; // a police officer directs the traffic here, there are no lights
}

export interface NetBusStopJson {
  id: string;
  name: string;
  lane: number;
  start: number;
  end: number;
}

export interface NetworkJson {
  meta: {
    netOffset: string;
    convBoundary: [number, number, number, number];
    origBoundary: string;
    proj: string;
    classes: Record<string, number>;
  };
  edges: NetEdgeJson[];
  lanes: NetLaneJson[];
  links: NetLinkJson[];
  junctions: NetJunctionJson[];
  tls: NetTlsJson[];
  busStops: NetBusStopJson[];
  cycleBlocks?: [number, number, number][]; // painted blocks of cycle crossings: x, y, direction
}

export interface VTypeJson {
  length: number;
  minGap: number;
  accel: number;
  decel: number;
  emergencyDecel: number;
  tau: number;
  sigma: number;
  maxSpeed: number;
  vClass: string;
  speedDev: number;
  width: number;
  lcStrategic: number;
  lcCooperative: number;
  lcSpeedGain: number;
  lcKeepRight: number;
  lcLookaheadLeft: number;
  lcAssertive: number;
  guiShape: string;
}

export interface VehicleJson {
  id: string;
  t: number; // scheduled depart (s after scenario begin)
  type: string;
  r: number[]; // route as edge indices
  sf: number; // speed factor drawn by SUMO for this seed
  dl: string; // departLane
  ds: string; // departSpeed
  line: string | null;
  stops: { busStop: string; dur: number }[] | null;
  chosen: boolean;
}

export interface DemandJson {
  seed: number;
  vTypes: Record<string, VTypeJson>;
  vehicles: VehicleJson[];
  persons?: PersonJson[];
  pedPaths?: PedPathJson[];
  bursts?: BurstJson[];
}

/** a pupil pulse (traci_run.py PtBursts): released at dwell start ("stop"), when the vehicle enters the stop
 *  edge ("edge") or at the timetable time ("timetable") */
export interface BurstJson {
  k: number;
  trigger: "stop" | "edge" | "timetable";
  vehicle: string | null;
  edge: string | null;
  time: number;
}

/** a pedestrian of the SUMO run: start time, kind (k: 0 adult, 1 child, 2 teenager), free walking speed, path index */
export interface PersonJson {
  id: string;
  t: number;
  k: number;
  v: number;
  p: number;
  b?: number; // pupil pulse that releases this person
}

/** the path pedestrians walked: polyline, crossings on it (start distance, length, direction) and walkingareas */
export interface PedPathJson {
  pts: number[];
  gates: { s: number; c: string; len: number; dir: number }[];
  was: { s0: number; s1: number; wa: string; pc: string | null; nc: string | null }[];
}

export interface MergeCourtesyJson {
  kerb_lane: string;
  through_lane: string;
  straight_edge: string;
  zone_start_m: number;
  merger_speed_ms: number;
  behind_m: number;
  max_yield_s: number;
  yield_share: number;
  once_per_pair?: boolean; // default true, as in traci_run.py
}

export interface StopDepartureJson {
  stop: string;
  target_lane: string;
  prefixes: string[];
  change_from_stop: boolean;
}

export interface RightTurnQueueJson {
  stop: string;
  kerb_lane: string;
  through_lane: string;
  bus_prefix: string;
  bus_length: number;
  turn_edge: string;
}

export interface ControllersJson {
  merge_courtesy: MergeCourtesyJson | null;
  stop_departure: StopDepartureJson[];
  right_turn_queue: RightTurnQueueJson | null;
}

export interface MeasureJson {
  concept: string;
  scenario: string;
  beginClock: number;
  end: number;
  window: [number, number];
  step: number;
  timeToTeleport: number;
  /** SUMO --ignore-junction-blocker (s); null or missing: a vehicle standing inside a junction blocks for ever */
  ignoreJunctionBlocker?: number | null;
  mainJunction: string;
  mainApproaches: Record<string, string>;
  queueChains: Record<string, [string, number, number][]>;
  queueSpeed: number;
  queueGap: number;
  controllers: ControllersJson;
}

export interface ReferenceJson {
  seed: number;
  source: string;
  arrivals_total: number;
  mean_travel_time_s: number;
  teleports: Record<string, number>;
  nw_bike_block_s?: number | null;
  traffic: {
    car_trips_in_window: number;
    arrived: number;
    arrivals_in_window: number;
    unfinished: number;
    mean_delay_s: number;
    approach_delay: Record<string, { trips: number; mean_delay_s: number | null }>;
    max_queue_m: Record<string, number>;
    trips_through_main_junction: number;
  };
}

export interface ScenarioData {
  network: NetworkJson;
  demand: DemandJson;
  measure: MeasureJson;
}
