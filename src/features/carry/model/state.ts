import type { Guard } from "@/features/patrol";
import type { Level } from "@/shared/world";
import {
  planTurn,
  poseAround,
  suggestTurn,
  type CorePose,
  type PartnerOrder,
  type TranslationPlan,
  type TurnPlan
} from "./core";
import { carryBlockedCells } from "./scene";

export interface CarryState {
  readonly pose: CorePose;
  readonly partnerOrder: PartnerOrder;
  readonly suggestion: TurnPlan | null;
  readonly plan: TurnPlan | null;
  readonly translation: TranslationPlan | null;
  readonly notice: string | null;
}

/**
 * The opening scene deliberately places the horizontal two-cell core on the
 * player start and the partner on its other grip. The stored plan is a genuine
 * blocked sweep toward the lower wall, so the map can mark the B end immediately.
 */
export function createCarry(
  level: Level,
  guards: readonly Pick<Guard, "cell">[],
  pendingGuardCells: readonly { x: number; y: number }[] = []
): CarryState {
  const pose = poseAround("a", level.start, 0);
  const blocked = carryBlockedCells(level, guards, pendingGuardCells);
  const plan = planTurn(pose, { pivot: "a", direction: 1, increments: 2, blocked });
  return {
    pose,
    partnerOrder: "wait",
    suggestion: suggestTurn(pose, blocked),
    plan,
    translation: null,
    notice: "伙伴尚未接到跟随命令；绿色虚影为当前可执行转向。"
  };
}

export function followOrder(carry: CarryState): CarryState {
  return {
    ...carry,
    partnerOrder: "follow",
    notice: "伙伴已接到跟随命令：直走同步移位，转弯时保持两端握住。"
  };
}
