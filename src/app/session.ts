import { directions, sameCell, cellKey, type Cell } from "@/shared/grid";
import type { Command, GuardPerception, RunEvent } from "@/shared/world";
import { archive, terrainAt, terrainRules } from "@/features/map";
import { createActor, stances, type Actor } from "@/features/player";
import { advanceGuards, createGuards, respondToClues, type Guard } from "@/features/patrol";
import { measure } from "@/features/alert";
import { describeTurn, initialEvent, type Objective } from "@/features/mission";
import { carryBlockedCells } from "@/features/carry/model/scene";
import { createCarry, followOrder, type CarryState } from "@/features/carry/model/state";
import {
  findPoseHit,
  footprintCells,
  isFullyInZone,
  planTranslation,
  planTurn,
  suggestTurn,
  type EndId,
  type TurnDirection,
  type TurnPlan
} from "@/features/carry/model/core";

export interface Session {
  readonly turn: number;
  readonly actor: Actor;
  readonly guards: readonly Guard[];
  readonly readings: readonly GuardPerception[];
  readonly objective: Objective;
  readonly log: readonly RunEvent[];
  readonly carry: CarryState;
}

export function startSession(): Session {
  const guards = createGuards(archive);
  const pending = advanceGuards(archive, guards).map((guard) => guard.cell);
  return {
    turn: 0,
    actor: createActor(archive.start),
    guards,
    readings: [],
    objective: { phase: "extract", securedAt: 0 },
    log: [
      initialEvent,
      { turn: 0, tone: "objective", text: "你与搬运伙伴已扶住横占两格的大型档案核心；按 F 或按钮发出跟随命令。" }
    ],
    carry: createCarry(archive, guards, pending)
  };
}

export function issueFollow(session: Session): Session {
  if (session.objective.phase === "escaped" || session.objective.phase === "caught") return session;
  return { ...session, carry: followOrder(session.carry) };
}

function gripCell(point: { x: number; y: number }): Cell {
  return { x: Math.round(point.x), y: Math.round(point.y) };
}

function uniqueCells(cells: readonly Cell[]): Cell[] {
  const seen = new Set<string>();
  const result: Cell[] = [];
  for (const cell of cells) {
    const key = cellKey(cell);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cell);
  }
  return result;
}

function normalizeTurn(command: Extract<Command, { type: "turn" }>): {
  pivot: EndId;
  direction: TurnDirection;
  increments: 1 | 2;
} {
  return {
    pivot: command.pivot === "player" ? "a" : command.pivot === "partner" ? "b" : command.pivot,
    direction: command.direction === "left" ? -1 : command.direction === "right" ? 1 : command.direction,
    increments: command.increments ?? 2
  };
}

export function applyCommand(session: Session, command: Command): Session {
  if (session.objective.phase === "escaped" || session.objective.phase === "caught") return session;
  if (command.type === "follow" || command.type === "partner-follow") return issueFollow(session);

  // Before the player has explicitly ordered the partner to follow, turning
  // can still be previewed, but the partner is not allowed to act autonomously.
  if (session.carry.partnerOrder !== "follow") {
    if (command.type === "turn") {
      const turn = normalizeTurn(command);
      const blocked = carryBlockedCells(archive, session.guards);
      const plan = planTurn(session.carry.pose, { ...turn, blocked });
      return {
        ...session,
        carry: {
          ...session.carry,
          plan,
          notice: "先发出跟随命令（F）；地图已预检这次转向。"
        }
      };
    }
    return {
      ...session,
      carry: { ...session.carry, notice: "搬运伙伴只接受玩家的跟随命令：按 F 后才能同步移动。" }
    };
  }

  const turn = session.turn + 1;

  // Deterministically preview the guards' following sidestep. Its destination is
  // included in the sweep blockers, so a corner occupied mid-round cannot be
  // treated as empty after the core has visually finished turning.
  const advanced = advanceGuards(archive, session.guards);
  const pendingGuardCells = advanced.map((guard) => guard.cell);
  const blocked = carryBlockedCells(archive, session.guards, pendingGuardCells);

  let pose = session.carry.pose;
  let resolvedPlan: TurnPlan | null = null;
  let displayPlan = session.carry.plan;
  let translation = session.carry.translation;
  let carryNotice: string | null = null;

  if (command.type === "move") {
    translation = planTranslation(session.carry.pose, directions[command.direction], blocked);
    displayPlan = null;
    if (translation.valid) {
      pose = translation.to;
    } else {
      carryNotice = "直走扫掠受阻，核心保持在原姿态。";
    }
  } else if (command.type === "turn") {
    const turn = normalizeTurn(command);
    resolvedPlan = planTurn(session.carry.pose, { ...turn, blocked });
    displayPlan = resolvedPlan;
    pose = resolvedPlan.committed;
    translation = null;
    carryNotice = resolvedPlan.blocked
      ? `${resolvedPlan.blocked.end === "a" ? "A（玩家）端" : "B（伙伴）端"}碰到障碍；停在 ${resolvedPlan.movedIncrements * 45}° 的最后合法姿态。`
      : `转向完成，当前为 ${pose.angle}° 姿态。`;
  } else {
    carryNotice = "原地稳住，等待一回合。";
  }

  const actor: Actor = {
    ...session.actor,
    cell: gripCell(pose.a),
    point: pose.a,
    facing: command.type === "move" ? command.direction : session.actor.facing
  };

  const trace = uniqueCells([
    ...footprintCells(pose),
    ...(translation?.valid ? translation.sweptCells : []),
    ...(resolvedPlan ? resolvedPlan.segments.filter((segment) => segment.valid).flatMap((segment) => segment.sweptCells) : [])
  ]);

  const footsteps = command.type === "move" && translation?.valid
    ? (() => {
        const cell = gripCell(pose.a);
        const stance = stances[actor.stance];
        const volume = Math.max(0, stance.volume + terrainRules[terrainAt(archive, cell)].noise);
        return volume > 0 ? [{ cell, volume }] : [];
      })()
    : [];

  const sensors = advanced.map((guard) => ({ id: guard.route.id, cell: guard.cell, facing: guard.facing }));
  const readings = measure(archive, sensors, trace, footsteps, session.readings, stances[actor.stance].sightGain);
  const guards = respondToClues(advanced, readings);
  const guardKeys = new Set(advanced.map((guard) => cellKey(guard.cell)));
  const coreHitGuard = findPoseHit(pose, guardKeys) !== null;
  const caught = coreHitGuard
    || advanced.some((guard) => sameCell(guard.cell, actor.cell))
    || readings.some((reading) => reading.points >= 100);

  let objective: Objective = caught
    ? { ...session.objective, phase: "caught" }
    : session.objective;
  if (!caught && archive.extractionZone && isFullyInZone(pose, archive.extractionZone)) {
    objective = { ...objective, phase: "escaped" };
  }

  const identified = guards.filter((guard, index) => guard.mode === "investigate" && advanced[index].mode !== guard.mode)
    .map((guard) => guard.route.id);
  const log = describeTurn({ turn, before: session.objective, after: objective, observations: readings, identified });
  const carryEvents: RunEvent[] = resolvedPlan?.blocked
    ? [{
        turn,
        tone: "alert",
        text: `${resolvedPlan.blocked.end === "a" ? "A（玩家）端" : "B（伙伴）端"}扫掠碰到${resolvedPlan.blocked.cell.x},${resolvedPlan.blocked.cell.y} 格障碍，已停在最后合法姿态。`
      }]
    : [];

  const nextGuardStep = advanceGuards(archive, guards);
  const nextBlocked = carryBlockedCells(archive, guards, nextGuardStep.map((guard) => guard.cell));
  const suggestion = suggestTurn(pose, nextBlocked);

  return {
    turn,
    actor,
    guards,
    readings,
    objective,
    log: [...session.log, ...log, ...carryEvents].slice(-24),
    carry: { pose, partnerOrder: "follow", suggestion, plan: displayPlan, translation, notice: carryNotice }
  };
}
