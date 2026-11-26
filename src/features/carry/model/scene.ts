import { cellKey, type Cell } from "@/shared/grid";
import type { Level } from "@/shared/world";
import { isWalkable } from "@/features/map/lib/layout";
import type { Guard } from "@/features/patrol";

/**
 * Builds the grid squares that the carried core may not enter. Guard cells are
 * included because a sidestep can occupy a corner while the core is sweeping.
 * `pendingGuardCells` lets the planner see the guard's already-determined next
 * step before the round is committed.
 */
export function carryBlockedCells(
  level: Level,
  guards: readonly Pick<Guard, "cell">[],
  pendingGuardCells: readonly Cell[] = []
): Set<string> {
  const blocked = new Set<string>();
  for (let y = 0; y < level.rows; y += 1) {
    for (let x = 0; x < level.columns; x += 1) {
      const cell = { x, y };
      if (!isWalkable(level, cell)) blocked.add(cellKey(cell));
    }
  }
  for (const guard of guards) blocked.add(cellKey(guard.cell));
  for (const cell of pendingGuardCells) blocked.add(cellKey(cell));
  return blocked;
}
