// Details drawer, transport speed controls, season lighting toggle, labels toggle, toast helper and divider control.

import type { Season } from "../world/season";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface WorkshopHandle {
  say: (text: string, ms?: number) => void;
  syncTransport: (running: boolean, speed: number) => void;
  syncSeason: (season: Season) => void;
}

export function bindWorkshop(
  onSpeed: (speed: number) => void,
  onToggleLabels: () => boolean,
  onSeason?: (season: Season) => void,
): WorkshopHandle {
  const workshop = $("workshop");
  const toggleWorkshop = (on: boolean) => {
    workshop.hidden = !on;
    $("btn-workshop").setAttribute("aria-expanded", String(on));
  };
  $("btn-workshop").addEventListener("click", () => toggleWorkshop(workshop.hidden));
  $("btn-close-workshop").addEventListener("click", () => toggleWorkshop(false));

  const speedButtons = [...document.querySelectorAll<HTMLButtonElement>("button.speed")];
  const runBtn = $<HTMLButtonElement>("btn-run");
  const syncTransport = (running: boolean, speed: number) => {
    runBtn.classList.toggle("paused", !running);
    runBtn.setAttribute("aria-pressed", String(!running));
    runBtn.setAttribute("aria-label", running ? "Pause" : "Abspielen");
    for (const b of speedButtons) {
      const on = running && Number(b.dataset.speed) === speed;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    }
  };

  for (const b of speedButtons) {
    b.addEventListener("click", () => {
      onSpeed(Number(b.dataset.speed));
    });
  }

  const seasonButtons = [...document.querySelectorAll<HTMLButtonElement>("button.season-btn")];
  const syncSeason = (season: Season) => {
    for (const b of seasonButtons) {
      const on = b.dataset.season === season;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    }
  };
  for (const b of seasonButtons) {
    b.addEventListener("click", () => {
      const s = b.dataset.season === "winter" ? "winter" : "summer";
      syncSeason(s);
      onSeason?.(s);
    });
  }

  $("btn-labels").addEventListener("click", () => {
    $("btn-labels").setAttribute("aria-pressed", String(onToggleLabels()));
  });

  let sayT = 0;
  const say = (text: string, ms = 1600) => {
    const el = $("toast");
    el.textContent = text;
    el.hidden = !text;
    clearTimeout(sayT);
    if (text && ms) sayT = window.setTimeout(() => (el.hidden = true), ms);
  };
  return { say, syncTransport, syncSeason };
}

export function bindDivider(getSplit: () => number, place: (x: number) => void): void {
  const divider = $("divider");
  const grip = $("grip");
  grip.addEventListener("pointerdown", (ev) => {
    grip.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const r = divider.getBoundingClientRect();
      place(Math.max(0.03, Math.min(0.97, (e.clientX - r.left) / r.width)));
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  });
  grip.addEventListener("keydown", (ev) => {
    const d = ev.key === "ArrowLeft" ? -0.04 : ev.key === "ArrowRight" ? 0.04 : 0;
    if (d) place(Math.max(0.03, Math.min(0.97, getSplit() + d)));
  });
}
