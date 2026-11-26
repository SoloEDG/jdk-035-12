import type { Cell } from "@/shared/grid";

/**
 * Continuous coordinates use grid-cell indices as cell centres.
 * Cell (x, y) therefore occupies [x - 0.5, x + 0.5] on both axes.
 */
export type Point = Readonly<{ x: number; y: number }>;
export type EndId = "a" | "b";
export type TurnDirection = -1 | 1;
export type PartnerOrder = "wait" | "follow";

export interface CorePose {
  /** Player grip. */
  readonly a: Point;
  /** Partner grip. */
  readonly b: Point;
  /** Direction from a to b, in CSS/screen degrees; only multiples of 45. */
  readonly angle: number;
}

export interface CollisionHit {
  readonly cell: Cell;
  readonly point: Point;
  readonly end: EndId;
  readonly distance: number;
}

export interface TurnSegment {
  readonly pivot: EndId;
  readonly direction: TurnDirection;
  readonly fromAngle: number;
  readonly toAngle: number;
  readonly from: CorePose;
  readonly to: CorePose;
  readonly valid: boolean;
  readonly sweptCells: readonly Cell[];
  readonly hit: CollisionHit | null;
  readonly hitAngle: number | null;
}

export interface TurnPlan {
  readonly pivot: EndId;
  readonly direction: TurnDirection;
  readonly requestedIncrements: number;
  readonly segments: readonly TurnSegment[];
  readonly committed: CorePose;
  readonly movedIncrements: number;
  readonly blocked: CollisionHit | null;
}

export interface TranslationPlan {
  readonly delta: Point;
  readonly from: CorePose;
  readonly to: CorePose;
  readonly valid: boolean;
  readonly sweptCells: readonly Cell[];
  readonly hit: CollisionHit | null;
}

export interface RectZone {
  /** Index of the first covered cell. */
  readonly x: number;
  readonly y: number;
  /** Size in whole cells. */
  readonly width: number;
  readonly height: number;
}

export interface Containment {
  readonly inside: boolean;
  readonly outside: readonly ("grip-a" | "grip-b" | "core")[];
}

const DIAGONAL = Math.SQRT1_2;
const EPS = 1e-7;

/** Radius of the capsule used for the large core and its two end grips. */
export const CORE_RADIUS = 0.46;
export const GRIP_DISTANCE = 1;

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`;
}

export function normalizeAngle(angle: number): number {
  const rounded = Math.round(angle / 45) * 45;
  return ((rounded % 360) + 360) % 360;
}

export function angleVector(angle: number): Point {
  switch (normalizeAngle(angle)) {
    case 0: return { x: 1, y: 0 };
    case 45: return { x: DIAGONAL, y: DIAGONAL };
    case 90: return { x: 0, y: 1 };
    case 135: return { x: -DIAGONAL, y: DIAGONAL };
    case 180: return { x: -1, y: 0 };
    case 225: return { x: -DIAGONAL, y: -DIAGONAL };
    case 270: return { x: 0, y: -1 };
    default: return { x: DIAGONAL, y: -DIAGONAL }; // 315
  }
}

export function poseAround(pivot: EndId, pivotPoint: Point, angle: number): CorePose {
  const normalized = normalizeAngle(angle);
  const u = angleVector(normalized);
  if (pivot === "a") {
    return {
      angle: normalized,
      a: { ...pivotPoint },
      b: { x: pivotPoint.x + u.x * GRIP_DISTANCE, y: pivotPoint.y + u.y * GRIP_DISTANCE }
    };
  }
  return {
    angle: normalized,
    a: { x: pivotPoint.x - u.x * GRIP_DISTANCE, y: pivotPoint.y - u.y * GRIP_DISTANCE },
    b: { ...pivotPoint }
  };
}

export function createPose(a: Point, b: Point, angle?: number): CorePose {
  if (angle !== undefined) return poseAround("a", a, angle);
  const raw = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  return { a: { ...a }, b: { ...b }, angle: normalizeAngle(raw) };
}

export function translatePose(pose: CorePose, delta: Point): CorePose {
  return {
    angle: pose.angle,
    a: { x: pose.a.x + delta.x, y: pose.a.y + delta.y },
    b: { x: pose.b.x + delta.x, y: pose.b.y + delta.y }
  };
}

export function poseCenter(pose: CorePose): Point {
  return { x: (pose.a.x + pose.b.x) / 2, y: (pose.a.y + pose.b.y) / 2 };
}

type BlockerPredicate = (cell: Cell) => boolean;

export function toBlockerPredicate(blocked: ReadonlySet<string> | readonly Cell[] | BlockerPredicate): BlockerPredicate {
  if (typeof blocked === "function") return blocked;
  if ("has" in blocked && typeof blocked.has === "function") {
    const keys = blocked as ReadonlySet<string>;
    return (cell) => keys.has(cellKey(cell));
  }
  const set = new Set((blocked as readonly Cell[]).map(cellKey));
  return (cell) => set.has(cellKey(cell));
}

function candidateCells(pose: CorePose): Cell[] {
  const center = poseCenter(pose);
  const reach = GRIP_DISTANCE / 2 + CORE_RADIUS + 0.75;
  const minX = Math.floor(center.x - reach);
  const maxX = Math.ceil(center.x + reach);
  const minY = Math.floor(center.y - reach);
  const maxY = Math.ceil(center.y + reach);
  const cells: Cell[] = [];
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) cells.push({ x, y });
  }
  return cells;
}

function closestPointOnCell(point: Point, cell: Cell): Point {
  return {
    x: Math.max(cell.x - 0.5, Math.min(point.x, cell.x + 0.5)),
    y: Math.max(cell.y - 0.5, Math.min(point.y, cell.y + 0.5))
  };
}

function distanceSquared(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function obbHitsCell(pose: CorePose, cell: Cell): { hit: boolean; depth: number } {
  const center = poseCenter(pose);
  const u = angleVector(pose.angle);
  const v = { x: -u.y, y: u.x };
  const delta = { x: cell.x - center.x, y: cell.y - center.y };
  const axes = [u, v, { x: 1, y: 0 }, { x: 0, y: 1 }];
  let minOverlap = Infinity;

  for (const axis of axes) {
    const obbRadius = 0.5 * Math.abs(u.x * axis.x + u.y * axis.y)
      + CORE_RADIUS * Math.abs(v.x * axis.x + v.y * axis.y);
    const cellRadius = 0.5 * (Math.abs(axis.x) + Math.abs(axis.y));
    const separation = Math.abs(delta.x * axis.x + delta.y * axis.y);
    const overlap = obbRadius + cellRadius - separation;
    if (overlap <= EPS) return { hit: false, depth: 0 };
    minOverlap = Math.min(minOverlap, overlap);
  }
  return { hit: true, depth: minOverlap };
}

function gripHitsCell(pose: CorePose, end: EndId, cell: Cell): CollisionHit | null {
  const grip = end === "a" ? pose.a : pose.b;
  const closest = closestPointOnCell(grip, cell);
  const distance = Math.sqrt(distanceSquared(grip, closest));
  if (distance + EPS >= CORE_RADIUS) return null;
  return { cell, point: closest, end, distance };
}

function poseTouchesCell(pose: CorePose, cell: Cell): boolean {
  return obbHitsCell(pose, cell).hit || gripHitsCell(pose, "a", cell) !== null
    || gripHitsCell(pose, "b", cell) !== null;
}

/**
 * Checks the complete capsule-shaped core and both grip circles against all
 * blocked grid squares. This is deliberately more than an endpoint vacancy
 * test: diagonal intermediate poses can clip corners.
 */
export function findPoseHit(pose: CorePose, blocked: Parameters<typeof toBlockerPredicate>[0]): CollisionHit | null {
  const isBlocked = toBlockerPredicate(blocked);
  let best: CollisionHit | null = null;

  for (const cell of candidateCells(pose)) {
    if (!isBlocked(cell)) continue;

    const gripA = gripHitsCell(pose, "a", cell);
    if (gripA && (!best || gripA.distance < best.distance)) best = gripA;
    const gripB = gripHitsCell(pose, "b", cell);
    if (gripB && (!best || gripB.distance < best.distance)) best = gripB;

    if (obbHitsCell(pose, cell).hit) {
      const center = poseCenter(pose);
      const u = angleVector(pose.angle);
      const along = (cell.x - center.x) * u.x + (cell.y - center.y) * u.y;
      const end: EndId = along >= 0 ? "b" : "a";
      const closest = closestPointOnCell(center, cell);
      const distance = Math.sqrt(distanceSquared(center, closest));
      const hit: CollisionHit = { cell, point: closest, end, distance };
      if (!best || distance < best.distance) best = hit;
    }
  }
  return best;
}

export function isPoseValid(pose: CorePose, blocked: Parameters<typeof findPoseHit>[1]): boolean {
  return findPoseHit(pose, blocked) === null;
}

function collectSweptCells(poses: readonly CorePose[]): Cell[] {
  const keys = new Set<string>();
  const cells: Cell[] = [];
  for (const pose of poses) {
    for (const cell of candidateCells(pose)) {
      if (!poseTouchesCell(pose, cell)) continue;
      const key = cellKey(cell);
      if (!keys.has(key)) {
        keys.add(key);
        cells.push(cell);
      }
    }
  }
  return cells;
}

/**
 * Plans one 45-degree sweep. The sweep is sampled densely enough that a one
 * cell guard step or wall corner cannot be missed. Collision is evaluated while
 * the angle changes, not after the visual rotation has completed.
 */
export function planTurnSegment(
  start: CorePose,
  pivot: EndId,
  direction: TurnDirection,
  blocked: Parameters<typeof findPoseHit>[1],
  samples = 56
): TurnSegment {
  const pivotPoint = pivot === "a" ? start.a : start.b;
  const fromAngle = normalizeAngle(start.angle);
  const toAngle = normalizeAngle(fromAngle + direction * 45);
  const startHit = findPoseHit(start, blocked);
  if (startHit) {
    return {
      pivot,
      direction,
      fromAngle,
      toAngle,
      from: start,
      to: start,
      valid: false,
      sweptCells: [startHit.cell],
      hit: startHit,
      hitAngle: fromAngle
    };
  }
  const sampledPoses: CorePose[] = [start];

  for (let i = 1; i <= samples; i += 1) {
    const t = i / samples;
    const angle = fromAngle + direction * 45 * t;
    const pose = poseAround(pivot, pivotPoint, angle);
    sampledPoses.push(pose);
    const hit = findPoseHit(pose, blocked);
    if (hit) {
      return {
        pivot,
        direction,
        fromAngle,
        toAngle,
        from: start,
        to: poseAround(pivot, pivotPoint, toAngle),
        valid: false,
        sweptCells: collectSweptCells(sampledPoses),
        hit,
        hitAngle: angle
      };
    }
  }

  const to = poseAround(pivot, pivotPoint, toAngle);
  return {
    pivot,
    direction,
    fromAngle,
    toAngle,
    from: start,
    to,
    valid: true,
    sweptCells: collectSweptCells([...sampledPoses, to]),
    hit: null,
    hitAngle: null
  };
}

/**
 * Attempts up to `increments` 45-degree portions. If the next portion is
 * blocked, the returned pose is the last legal horizontal/vertical/diagonal
 * pose before that portion.
 */
export function planTurn(
  start: CorePose,
  options: {
    readonly pivot: EndId;
    readonly direction: TurnDirection;
    readonly increments?: number;
    readonly blocked: Parameters<typeof findPoseHit>[1];
  }
): TurnPlan {
  const requestedIncrements = options.increments ?? 2;
  const segments: TurnSegment[] = [];
  let committed = start;
  let blockedHit: CollisionHit | null = null;

  for (let i = 0; i < requestedIncrements; i += 1) {
    const segment = planTurnSegment(committed, options.pivot, options.direction, options.blocked);
    segments.push(segment);
    if (!segment.valid || segment.hit) {
      blockedHit = segment.hit;
      break;
    }
    committed = segment.to;
  }

  return {
    pivot: options.pivot,
    direction: options.direction,
    requestedIncrements,
    segments,
    committed,
    movedIncrements: segments.filter((segment) => segment.valid).length,
    blocked: blockedHit
  };
}

/** Finds one legal 45-degree turn from the current pose for map preview. */
export function suggestTurn(
  pose: CorePose,
  blocked: Parameters<typeof findPoseHit>[1]
): TurnPlan | null {
  for (const pivot of ["a", "b"] as const) {
    for (const direction of [-1, 1] as const) {
      const plan = planTurn(pose, { pivot, direction, increments: 1, blocked });
      if (plan.movedIncrements === 1 && !plan.blocked) return plan;
    }
  }
  return null;
}

export function planTranslation(
  start: CorePose,
  delta: Point,
  blocked: Parameters<typeof findPoseHit>[1],
  samples = 18
): TranslationPlan {
  const to = translatePose(start, delta);
  const startHit = findPoseHit(start, blocked);
  if (startHit) {
    return { delta, from: start, to: start, valid: false, sweptCells: [startHit.cell], hit: startHit };
  }
  const sampled: CorePose[] = [start];
  for (let i = 1; i <= samples; i += 1) {
    const t = i / samples;
    const pose: CorePose = {
      angle: start.angle,
      a: { x: start.a.x + delta.x * t, y: start.a.y + delta.y * t },
      b: { x: start.b.x + delta.x * t, y: start.b.y + delta.y * t }
    };
    sampled.push(pose);
    const hit = findPoseHit(pose, blocked);
    if (hit) {
      return {
        delta,
        from: start,
        to: start,
        valid: false,
        sweptCells: collectSweptCells(sampled),
        hit
      };
    }
  }
  return { delta, from: start, to, valid: true, sweptCells: collectSweptCells([...sampled, to]), hit: null };
}

export function zoneBounds(zone: RectZone) {
  return {
    left: zone.x - 0.5,
    top: zone.y - 0.5,
    right: zone.x + zone.width - 0.5,
    bottom: zone.y + zone.height - 0.5
  };
}

function pointInsideZone(point: Point, zone: RectZone): boolean {
  const bounds = zoneBounds(zone);
  return point.x >= bounds.left - EPS && point.x <= bounds.right + EPS
    && point.y >= bounds.top - EPS && point.y <= bounds.bottom + EPS;
}

/**
 * Strict containment test. Merely crossing or touching the evacuation rectangle
 * is not extraction: both grips and the full capsule extents of the core must be
 * inside. The zone is axis-aligned, so these extrema are sufficient.
 */
export function containmentInZone(pose: CorePose, zone: RectZone): Containment {
  const outside: ("grip-a" | "grip-b" | "core")[] = [];
  if (!pointInsideZone(pose.a, zone)) outside.push("grip-a");
  if (!pointInsideZone(pose.b, zone)) outside.push("grip-b");

  const bounds = zoneBounds(zone);
  const center = poseCenter(pose);
  const u = angleVector(pose.angle);
  const extentX = GRIP_DISTANCE / 2 * Math.abs(u.x) + CORE_RADIUS;
  const extentY = GRIP_DISTANCE / 2 * Math.abs(u.y) + CORE_RADIUS;
  const coreInside = center.x - extentX >= bounds.left - EPS
    && center.x + extentX <= bounds.right + EPS
    && center.y - extentY >= bounds.top - EPS
    && center.y + extentY <= bounds.bottom + EPS;
  if (!coreInside) outside.push("core");
  return { inside: outside.length === 0, outside };
}

export function isFullyInZone(pose: CorePose, zone: RectZone): boolean {
  return containmentInZone(pose, zone).inside;
}

/** All integer cells overlapped by a legal/result pose, useful for sensors. */
export function footprintCells(pose: CorePose): Cell[] {
  return candidateCells(pose).filter((cell) => poseTouchesCell(pose, cell));
}
