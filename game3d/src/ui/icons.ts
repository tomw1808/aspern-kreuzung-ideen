// Shared minimalist 16x16 currentColor inline SVG icons (stroke-width 1.6) for the five scenario families.
// Always marked aria-hidden="true" so accessible names and textContent assertions stay untouched.

export type ScenarioFamily = "today" | "signals" | "roundabout" | "turbo" | "dorfplatz";

export function scenarioFamily(id: string): ScenarioFamily | null {
  if (id.startsWith("today_eigenes_gruen")) return "signals";
  if (id.startsWith("today")) return "today";
  if (id.startsWith("k4a_")) return "roundabout";
  if (id.startsWith("k4b_")) return "turbo";
  if (id.startsWith("k2d_")) return "dorfplatz";
  return null;
}

const SVG_OPEN =
  '<svg class="ico-fam" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">';

const PATHS: Record<ScenarioFamily, string> = {
  // 1. Heute: clean 3-arm junction / crossroads mark (NW, E, SW arms meeting at Heldenplatz)
  today:
    '<path d="M8 8L3 3.5M8 8L14 6.5M8 8V14"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/>',
  // 2. Neue Ampelschaltung: crisp traffic-light housing with 3 signal dots
  signals:
    '<rect x="4.5" y="1.5" width="7" height="13" rx="2.4"/><circle cx="8" cy="4.7" r="1.15" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="8" cy="11.3" r="1.15" fill="currentColor" stroke="none"/>',
  // 3. Kleiner Kreisverkehr: compact circular roundabout ring + 3 radiating arms
  roundabout:
    '<circle cx="8" cy="8" r="3.4"/><path d="M8 1.6V4.6M13.8 11.2L11 9.6M2.2 11.2L5 9.6"/>',
  // 4. Turbokreisverkehr: spiral snail-shell roundabout + bypass arrow curving past
  turbo:
    '<path d="M8 11.6a3.6 3.6 0 1 1 3.5-4.3"/><path d="M13.5 9.5C13.5 5.2 10.6 2.5 5.8 2.5H3.2"/><path d="M5 1L3 2.5L5 4"/>',
  // 5. Dorfplatz Aspern: stylized village tree over a subtle plaza arc
  dorfplatz:
    '<path d="M8 13.5V7.5"/><path d="M8 2.2a3.4 3.4 0 0 1 3.1 4.7a2.6 2.6 0 0 1-1.3 3.3H6.2a2.6 2.6 0 0 1-1.3-3.3A3.4 3.4 0 0 1 8 2.2z"/><path d="M3.2 13.8h9.6"/>',
};

export function familyIconHtml(family: ScenarioFamily | null): string {
  return family ? `${SVG_OPEN}${PATHS[family]}</svg>` : "";
}

export function scenarioIconHtml(scenarioId?: string): string {
  return scenarioId ? familyIconHtml(scenarioFamily(scenarioId)) : "";
}

export function checkIconHtml(): string {
  return '<svg class="ico-check" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.4L6.4 11.8L13 4.6"/></svg>';
}
