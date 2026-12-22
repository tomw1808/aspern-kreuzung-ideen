// Shared render-category dimensions and articulated section counts used by both the worker and 3D scene.

/** Box sizes per render category: length, height, width (m). */
export const CAT_SIZE: [number, number, number][] = [
  [4.5, 1.5, 1.8], // car
  [10, 3.2, 2.5], // truck
  [12, 3.0, 2.5], // bus
  [18, 3.0, 2.5], // articulated bus (92A)
  [35, 3.2, 2.4], // tram
  [1.8, 1.6, 0.6], // bicycle with rider
];

/** Articulated categories drawn as sections: category -> number of sections. */
export const SECTIONS: Record<number, number> = { 3: 2, 4: 3 };
