// The scenario list (public/data/scenarios.json): the page is driven by it, no page code per scenario.

import type { Pose } from "./world/stage";

/** camera positions by name; those today's state alone has (approach, conflict, wide) belong to the problem cards */
export type View = "open" | "overview" | "child" | "heatmap" | "zebra" | "boulevard" | "approach" | "conflict" | "wide" | "zip";

export interface Scenario {
  id: string;
  label: string;
  status: "simulated" | "idea";
  /** an idea: how far it is, if it is more than an idea */
  state?: string;
  data?: string;
  dressing?: boolean;
  /** measures combined with a main idea: a simulated entry of its own, with its own data and address */
  addons?: string[];
  /** the main idea an add-on belongs to */
  base?: string;
  /** words on the button in the second row, "Dazu: Schutzweg Biberhaufenweg" */
  choice?: string;
  /** heading of the second row for a main idea with add-ons (default: "Dazu: Schutzweg Biberhaufenweg") */
  addonGroupLabel?: string;
  /** camera view opened when selecting this scenario from an add-on or idea card */
  focusView?: View;
  /** comparison label used in the add-on trade-off box against this base scenario */
  baseCompareLabel?: string;
  /** what the page says in words about the crossing on Biberhaufenweg */
  zebra?: string;
  /** false for a 1-seed simulated probe that does not have 5-seed figures.json yet */
  figures?: boolean;
  /** what the simulation cannot show or has not proven: stands with the price */
  limit?: string;
  sentence: string;
  test?: string;
  cameras?: Partial<Record<View, Pose>>;
}

export interface ScenarioList {
  origin: [number, number];
  from: string;
  to: string;
  /** e-mail or web address for ideas and data; kept empty when using the modal */
  contact: string;
  /** who answers there; kept empty when using the modal */
  contactName?: string;
  /** optional GitHub Issues URL shown inside the submission modal */
  issuesUrl?: string;
  scenarios: Scenario[];
}

export async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

/** the buttons of the main row: today and the main ideas, without combinations */
export const mainRow = (l: ScenarioList): Scenario[] => l.scenarios.filter((s) => !s.addons?.length);

/** the main idea of a combination, otherwise the scenario itself */
export const baseOf = (l: ScenarioList, s: Scenario): Scenario => l.scenarios.find((x) => x.id === s.base) ?? s;

/** the second row: the main idea as it is, then its add-ons; empty if it has none */
export function choices(l: ScenarioList, s: Scenario): Scenario[] {
  const b = baseOf(l, s);
  const more = l.scenarios.filter((x) => x.base === b.id);
  return more.length ? [b, ...more] : [];
}

/** today's state: the reference every idea is compared with */
export const reference = (l: ScenarioList): Scenario => l.scenarios[0];

/** the scenario an address asks for (?variante=), today's if it names none or an unknown one */
export function fromAddress(l: ScenarioList, search: string): Scenario {
  const v = new URLSearchParams(search).get("variante");
  return l.scenarios.find((s) => s.id === v || s.data === v) ?? reference(l);
}
