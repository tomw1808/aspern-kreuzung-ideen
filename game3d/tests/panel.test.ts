import { afterEach, describe, expect, it } from "vitest";
import type { NetTlsJson } from "../src/engine/types";
import { SignalPanel } from "../src/ui/panel";

interface FakeEl {
  tag: string;
  children: FakeEl[];
  textContent: string;
  value: string;
  title: string;
  className: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  listeners: Record<string, (() => void)[]>;
  classes: Set<string>;
  classList: {
    toggle(c: string, on?: boolean): void;
    remove(c: string): void;
    contains(c: string): boolean;
  };
  innerHTML: string;
  appendChild(c: FakeEl): FakeEl;
  append(...cs: FakeEl[]): void;
  setAttribute(k: string, v: string): void;
  addEventListener(ev: string, fn: () => void): void;
  click(): void;
  querySelector(sel: string): FakeEl | null;
}

function makeEl(tag: string): FakeEl {
  const classes = new Set<string>();
  const el: FakeEl = {
    tag,
    children: [],
    textContent: "",
    value: "",
    title: "",
    className: "",
    style: {},
    dataset: {},
    attrs: {},
    listeners: {},
    classes,
    classList: {
      toggle(c: string, on?: boolean) {
        if (on === undefined ? !classes.has(c) : on) classes.add(c);
        else classes.delete(c);
      },
      remove(c: string) {
        classes.delete(c);
      },
      contains(c: string) {
        return classes.has(c);
      },
    },
    get innerHTML() {
      return this._html ?? "";
    },
    set innerHTML(v: string) {
      this._html = v;
      if (v === "") this.children = [];
    },
    appendChild(c: FakeEl) {
      this.children.push(c);
      return c;
    },
    append(...cs: FakeEl[]) {
      this.children.push(...cs);
    },
    setAttribute(k: string, v: string) {
      this.attrs[k] = v;
    },
    addEventListener(ev: string, fn: () => void) {
      (this.listeners[ev] ??= []).push(fn);
    },
    click() {
      for (const fn of this.listeners.click ?? []) fn();
    },
    querySelector(sel: string): FakeEl | null {
      const cls = sel.startsWith(".") ? sel.slice(1) : "";
      for (const c of this.children) {
        if (cls && c.className === cls) return c;
        const found = c.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
  } as FakeEl & { _html?: string };
  return el;
}

function installFakeDom() {
  const ids: Record<string, FakeEl> = {
    "sig-table": makeEl("table"),
    "sig-cycle": makeEl("div"),
    "sig-msg": makeEl("div"),
    "sig-legend": makeEl("div"),
    "btn-apply": makeEl("button"),
    "btn-reset": makeEl("button"),
  };
  const fakeDoc = {
    getElementById: (id: string) => ids[id] ?? null,
    createElement: (tag: string) => makeEl(tag),
    activeElement: null,
  };
  (globalThis as unknown as { document?: unknown }).document = fakeDoc;
  return ids;
}

const progA: NetTlsJson = {
  id: "main",
  active: "a",
  junction: null,
  labels: { "0": ["Nordwest"], "1": ["Schutzweg"] },
  programs: {
    a: {
      offset: 0,
      type: "static",
      phases: [
        { d: 44, s: "GG" },
        { d: 3, s: "yy" },
        { d: 25, s: "rr" },
      ],
    },
  },
};

const progB: NetTlsJson = {
  id: "main",
  active: "b",
  junction: null,
  labels: { "0": ["Nordwest"], "1": ["Schutzweg (eigene Phase)"] },
  programs: {
    b: {
      offset: 0,
      type: "static",
      phases: [
        { d: 30, s: "Gr" },
        { d: 3, s: "yr" },
        { d: 18, s: "rG" },
        { d: 4, s: "rr" },
      ],
    },
  },
};

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe("SignalPanel switching between signalised scenarios", () => {
  it("rebuilds phase rows and fires only the active scenario callback once", () => {
    const ids = installFakeDom();
    const callsA: number[][] = [];
    const callsB: number[][] = [];

    const panel = new SignalPanel(progA, (t) => `${t}s`, (d) => callsA.push(d));
    // header row + 3 phase rows
    expect(ids["sig-table"].children.length).toBe(4);
    ids["btn-apply"].click();
    expect(callsA).toEqual([[44, 3, 25]]);

    // Switch to a second signalised main junction with 4 phases (e.g. today_eigenes_gruen)
    panel.setProgram(progB, (d) => callsB.push(d));
    // Old rows cleared; header row + 4 new phase rows
    expect(ids["sig-table"].children.length).toBe(5);
    expect(ids["sig-legend"].innerHTML).toContain("Schutzweg (eigene Phase)");

    // Apply fires ONLY progB's callback, ONCE, with progB's 4 durations
    ids["btn-apply"].click();
    expect(callsA).toEqual([[44, 3, 25]]);
    expect(callsB).toEqual([[30, 3, 18, 4]]);

    // Reset restores progB's base durations and fires progB's callback once
    ids["btn-reset"].click();
    expect(callsB).toEqual([
      [30, 3, 18, 4],
      [30, 3, 18, 4],
    ]);
  });
});
