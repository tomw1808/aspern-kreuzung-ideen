import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeBits, decodeRequest, mustYield } from "../src/engine/rightOfWay";
import type { NetworkJson } from "../src/engine/types";

describe("right-of-way decoding (SUMO <request> bit strings)", () => {
  it("reads the last character as link 0", () => {
    expect(decodeBits("0001")).toEqual([0]);
    expect(decodeBits("1000")).toEqual([3]);
    expect(decodeBits("0110")).toEqual([1, 2]);
    expect(decodeBits("0000")).toEqual([]);
  });

  it("decodes a priority T-junction: the minor left turn yields to both major movements", () => {
    // links: 0 major through E->W, 1 major through W->E, 2 minor left from the side road
    const response = ["000", "000", "011"];
    const foes = ["100", "100", "011"];
    const row = decodeRequest(response, foes);
    expect(row.yieldsTo[2]).toEqual([0, 1]);
    expect(row.yieldsTo[0]).toEqual([]);
    expect(row.foes[0]).toEqual([2]);
    expect(mustYield(row, 2, 0)).toBe(true);
    expect(mustYield(row, 0, 2)).toBe(false);
  });

  it("decodes the exported table of the main junction (Siegesplatz)", () => {
    const net = JSON.parse(
      readFileSync(join(__dirname, "..", "public", "data", "today_school_rush", "network.json"), "utf8"),
    ) as NetworkJson;
    const j = net.junctions.find((x) => x.id === "siegesplatz_junction")!;
    const row = decodeRequest(j.resp, j.foes);
    expect(j.resp.length).toBe(12); // 9 vehicle and bicycle links + 3 pedestrian crossings (indexes 9-11)
    // named by the road they cross: c0 north, c1 Siegesplatz, c3 SW arm; no c2 (the cycle path ends at the kerb)
    expect(j.crossings.map((c) => [c.id.split("_").pop(), c.ji])).toEqual([["c0", 9], ["c1", 10], ["c3", 11]]);
    // links 0 and 1, Nordwest -> Südwest-Arm lanes 1 and 2 (note 34), give way to the left turns from the
    // east (5, 6) and to the crossings they pass (9, 11)
    const ji = (k: number) => net.links.find((l) => net.junctions[l.j] === j && l.ji === k)!;
    expect([0, 1].map((k) => net.lanes[ji(k).to].id)).toEqual(["85704885_1", "85704885_2"]);
    expect(ji(0).from).toBe(ji(1).from);
    for (const k of [0, 1]) expect(row.yieldsTo[k]).toEqual([5, 6, 9, 11]);
    // crossings never yield in the table; their conflicts are listed as foes
    for (const c of [9, 10, 11]) expect(row.yieldsTo[c]).toEqual([]);
    // the only bicycle link left is the southbound one; nothing leaves the ended cycle path
    const from = net.links.filter((l) => net.junctions[l.j] === j).map((l) => net.lanes[l.from].id);
    expect(from.some((id) => id.startsWith("535349104#0"))).toBe(false);
    // every link a link yields to is also listed as its foe
    for (let i = 0; i < j.resp.length; i++) for (const k of row.yieldsTo[i]) expect(row.foes[i]).toContain(k);
  });
});
