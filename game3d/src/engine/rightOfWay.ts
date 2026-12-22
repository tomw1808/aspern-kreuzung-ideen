// Decoding of SUMO's junction right-of-way table (<request index=i response=... foes=...>).
//
// Both strings hold one character per junction link, in reverse order: the LAST character is link 0.
// response[i] bit j = 1: link i must yield to link j.
// foes[i] bit j = 1: links i and j conflict (their paths cross or merge).

export function decodeBits(bits: string): number[] {
  const out: number[] = [];
  const n = bits.length;
  for (let k = 0; k < n; k++) {
    if (bits.charCodeAt(k) === 49 /* '1' */) out.push(n - 1 - k);
  }
  return out.sort((a, b) => a - b);
}

export interface RightOfWay {
  /** yieldsTo[i] = junction link indices link i must give way to */
  yieldsTo: number[][];
  /** foes[i] = junction link indices that conflict with link i */
  foes: number[][];
}

export function decodeRequest(response: string[], foes: string[]): RightOfWay {
  return { yieldsTo: response.map(decodeBits), foes: foes.map(decodeBits) };
}

/** true when link i has to give way to link j according to the table */
export function mustYield(row: RightOfWay, i: number, j: number): boolean {
  return row.yieldsTo[i]?.includes(j) ?? false;
}
