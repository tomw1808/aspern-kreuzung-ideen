// Krauss car following with SUMO's vType parameters (accel, decel, emergencyDecel, tau, sigma, minGap).
// Continuous-time forms of SUMO's MSCFModel_Krauss with the Euler position update used at 0.5 s steps.

export interface CfParams {
  accel: number;
  decel: number;
  emergencyDecel: number;
  tau: number;
  sigma: number;
}

/**
 * Highest speed now that still lets the follower stop behind a leader that brakes at its own deceleration,
 * after a reaction time tau. gap = leader back - follower front - minGap.
 */
export function safeFollowSpeed(p: CfParams, gap: number, leaderSpeed: number, leaderDecel: number): number {
  const b = p.decel;
  const g = gap + (leaderSpeed * leaderSpeed) / (2 * Math.max(leaderDecel, 0.1));
  if (g <= 0) return 0;
  const bt = b * p.tau;
  return Math.max(0, -bt + Math.sqrt(bt * bt + 2 * b * g));
}

/** Highest speed that still allows stopping within distance d, braking at decel in steps of dt. */
export function stopSpeed(p: CfParams, d: number, dt: number): number {
  if (d <= 0) return 0;
  const b = p.decel;
  const h = (b * dt) / 2;
  return Math.max(0, -h + Math.sqrt(h * h + 2 * b * d));
}

/** Highest speed now that lets the vehicle slow to vLimit by the time it has covered distance d. */
export function approachLimitSpeed(p: CfParams, d: number, vLimit: number): number {
  return Math.sqrt(vLimit * vLimit + 2 * p.decel * Math.max(d, 0));
}

export function brakeGap(p: CfParams, v: number): number {
  return (v * v) / (2 * p.decel);
}

/** Gap the follower needs behind a leader to be safe (used for lane-change acceptance). */
export function secureGap(p: CfParams, v: number, leaderSpeed: number, leaderDecel: number): number {
  return Math.max(0, v * p.tau + (v * v) / (2 * p.decel) - (leaderSpeed * leaderSpeed) / (2 * Math.max(leaderDecel, 0.1)));
}

/**
 * Krauss step: vWanted is min(v + accel*dt, allowed speed, every safe speed). Dawdling removes up to
 * sigma*accel*dt at random; the result never decelerates harder than decel unless safety needs it
 * (then down to emergencyDecel).
 */
export function krauss(p: CfParams, v: number, vWanted: number, dt: number, rand: number): number {
  const vMin = Math.max(0, v - p.decel * dt);
  const vMax = Math.min(v + p.accel * dt, vWanted);
  if (vMax < vMin) {
    // safety demands harder braking than normal decel
    return Math.max(vMax, v - p.emergencyDecel * dt, 0);
  }
  const vDawdle = Math.max(0, vMax - p.sigma * p.accel * dt * rand);
  return Math.max(vMin, vDawdle);
}

/** Seconds to cover distance d starting at v0, accelerating at a up to vMax. */
export function timeToCover(d: number, v0: number, a: number, vMax: number): number {
  if (d <= 0) return 0;
  const v0c = Math.min(v0, vMax);
  const tAcc = (vMax - v0c) / Math.max(a, 0.1);
  const dAcc = v0c * tAcc + 0.5 * a * tAcc * tAcc;
  if (d <= dAcc) {
    // d = v0 t + a t^2 / 2
    return (-v0c + Math.sqrt(v0c * v0c + 2 * a * d)) / Math.max(a, 0.1);
  }
  return tAcc + (d - dAcc) / Math.max(vMax, 0.1);
}
