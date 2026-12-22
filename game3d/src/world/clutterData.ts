// Site-specific positions and dimensions of street clutter around the Aspern school junction.
// Every item states its source:
//   OSM      OpenStreetMap
//   CITY     city map (Stadt Wien)
//   AERIAL   read from the city's aerial photo, good to about 0.3 m
//   ASSUMED  seen on site, place or size set by eye

export type P = [number, number];

export type Face =
  | "lorry"
  | "plate"
  | "nostop"
  | "children"
  | "forty"
  | "blue"
  | "white"
  | "green"
  | "board"
  | "keepRight"
  | "chevron"
  | "zebraSign"
  | "schulweg";

export const CELL: Record<Face | "disc" | "tri" | "rect", number> = {
  lorry: 0, plate: 1, nostop: 2, children: 3, forty: 4, blue: 5, white: 6, green: 7, board: 8, disc: 9, tri: 10, rect: 11,
  keepRight: 12, chevron: 13, zebraSign: 14, schulweg: 15,
};

export const BACK: Record<Face, "disc" | "tri" | "rect"> = {
  lorry: "disc", plate: "rect", nostop: "disc", children: "tri", forty: "disc", blue: "rect", white: "rect", green: "rect", board: "rect",
  keepRight: "disc", chevron: "rect", zebraSign: "rect", schulweg: "rect",
};

export const STEEL = 0xb9bec0;
export const DARK = 0x3a3f42;

/** tall poles. AERIAL; height 8 m from the cameras mapped on the north-east one (OSM), the western one ASSUMED alike */
export const POLES: { at: P; h: number }[] = [
  { at: [968.7, 609.3], h: 8 },
  { at: [988.9, 619.2], h: 8 },
  // poles at the Biberhaufenweg / Langobardenstraße SW corner. ASSUMED
  { at: [932.2, 488.3], h: 6 },
];

/** wires between tall poles and lamps. ASSUMED: seen on site, which poles they hang on is not mapped */
export const WIRES: [P, P, number, number][] = [
  [[968.7, 609.3], [988.9, 619.2], 7.8, 7.8],
  [[968.7, 609.3], [987.5, 590.2], 7.6, 7.2],
  [[988.9, 619.2], [987.5, 590.2], 7.7, 7.2],
  [[988.9, 619.2], [1036.7, 584.7], 7.5, 7.2],
];

/** signs: direction they face (degrees, 0 = east, 90 = north), post (null: on a pole that is there), plates from top to bottom */
export const SIGNS: { at: P; face: number; post: number | null; lawn?: boolean; zebra?: boolean; plates: [Face, number, number, number][] }[] = [
  // direction signs on the western pole. ASSUMED: height and size
  { at: [968.7, 609.3], face: 88, post: null, plates: [["blue", 5.3, 1.5, 0.42], ["white", 4.8, 1.5, 0.42], ["green", 4.25, 1.6, 0.5]] },
  // lorry ban and no stopping behind the zebra. Post AERIAL, heights ASSUMED
  { at: [967.6, 604.5], face: 78, post: 3.3, plates: [["lorry", 2.95, 0.64, 0.64], ["plate", 2.5, 0.6, 0.2], ["nostop", 2.06, 0.6, 0.6]] },
  // children and 40 further south. ASSUMED
  { at: [959.3, 583.0], face: 78, post: 3.0, plates: [["children", 2.65, 0.68, 0.6], ["forty", 2.02, 0.6, 0.6]] },
  // signpost of the cycle route (OSM)
  { at: [986.4, 621.3], face: 205, post: 2.9, plates: [["green", 2.6, 0.9, 0.26]] },
  // notice board at the school's lawn. ASSUMED
  { at: [987.3, 586.6], face: 148, post: null, lawn: true, plates: [["board", 1.35, 1.0, 0.75]] },
  // street sign at the Biberhaufenweg / Langobardenstraße SW corner. ASSUMED
  { at: [933.2, 487.5], face: 35, post: 2.8, plates: [["white", 2.45, 0.9, 0.24], ["white", 2.15, 0.9, 0.24]] },
  // Biberhaufenweg middle island, southern nose: pass-right sign and red-white chevron board. Place CITY, heights ASSUMED
  { at: [941.2, 471.5], face: 252, post: 2.3, plates: [["keepRight", 2.0, 0.6, 0.6], ["chevron", 1.15, 0.34, 1.0]] },
  // Biberhaufenweg police zebra: pedestrian crossing sign + "Schulweg" on the island beside the zebra and on the east pavement. ASSUMED
  { at: [942.3, 474.9], face: 252, post: 2.9, zebra: true, plates: [["zebraSign", 2.55, 0.64, 0.64], ["schulweg", 2.08, 0.64, 0.22]] },
  { at: [948.7, 475.8], face: 252, post: 2.9, zebra: true, plates: [["zebraSign", 2.55, 0.64, 0.64], ["schulweg", 2.08, 0.64, 0.22]] },
];

/** green cycle path around the south-west corner, left and right edge from north to south. AERIAL */
export const PATH_L: P[] = [[971.7, 618.2], [970.4, 617.9], [969.2, 617.2], [967.9, 616.2], [967.3, 615.0], [966.9, 613.5], [966.3, 611.0], [965.6, 608.4], [964.7, 605.0], [963.9, 601.8], [963.1, 598.1]];
export const PATH_R: P[] = [[971.6, 614.8], [970.6, 614.5], [969.6, 613.7], [968.8, 612.5], [968.2, 611.1], [967.7, 609.3], [966.9, 606.3], [966.1, 603.1], [965.4, 600.1], [964.9, 598.0]];

/** its white edges go on to the south without the green. AERIAL */
export const EDGE_ON: [P, P][] = [[[963.1, 598.1], [961.4, 589.8]], [[964.9, 598.0], [962.8, 589.9]]];

/** low fence and railing along the edges of the school's lawns, and fence around the car park behind the Biberhaufenweg corner. Lines CITY, heights ASSUMED */
export const FENCES: { lawn?: P; line: P[]; h: number; k: number }[] = [
  { lawn: [995, 587], line: [[984.2, 579.9], [990.6, 589.8], [994.3, 592.5], [997.3, 593.2], [1002.6, 592.3]], h: 0.55, k: DARK },
  { lawn: [985, 572], line: [[977.0, 566.8], [978.2, 568.3], [980.9, 570.4], [989.4, 575.5]], h: 0.72, k: 0x2c3135 },
  { line: [[917.2, 491.9], [931.5, 487.5], [932.1, 487.4], [927.0, 465.6]], h: 1.2, k: DARK },
];

/** tactile strips on the SW pavement corner of Biberhaufenweg / Langobardenstraße. ASSUMED */
export const TACTILE: [P, P][] = [
  [[930.8, 489.6], [934.0, 488.6]],
  [[934.3, 486.6], [935.4, 482.8]],
];

/** bushes in front of the school's middle part. ASSUMED: place and size; x, y, radius, height */
export const BUSHES: [number, number, number, number][] = [
  [998.2, 572.6, 1.2, 1.7], [1000.2, 573.9, 1.3, 1.9], [1002.4, 575.2, 1.1, 1.5], [991.0, 568.9, 1.3, 1.9], [989.2, 567.4, 1.4, 2.0], [987.2, 566.0, 1.2, 1.6], [1004.4, 576.6, 1.0, 1.3],
];

export const COLUMN: P = [975.9, 569.6]; // advertising column, without advertising. ASSUMED
export const FLAGPOLE: P = [989.6, 582.4]; // ASSUMED

/** switch cabinets beside the cycle path. Place AERIAL, height ASSUMED; x, y, length */
export const CABINETS: [number, number, number][] = [[958.6, 593.3, 1.5], [958.2, 591.6, 1.4]];
