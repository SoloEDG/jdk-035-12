<script setup lang="ts">
import { computed } from "vue";
import {
  angleVector,
  containmentInZone,
  CORE_RADIUS,
  GRIP_DISTANCE,
  poseAround,
  zoneBounds,
  type CollisionHit,
  type CorePose,
  type EndId,
  type PartnerOrder,
  type Point,
  type RectZone,
  type TranslationPlan,
  type TurnPlan,
  type TurnSegment
} from "../model/core";

const props = defineProps<{
  pose: CorePose;
  columns: number;
  rows: number;
  zone?: RectZone | null;
  suggestion?: TurnPlan | null;
  plan?: TurnPlan | null;
  translation?: TranslationPlan | null;
  partnerOrder?: PartnerOrder;
  showPlayer?: boolean;
}>();

const coreRect = computed(() => ({
  x: -(GRIP_DISTANCE / 2 + CORE_RADIUS),
  y: -CORE_RADIUS,
  width: GRIP_DISTANCE + CORE_RADIUS * 2,
  height: CORE_RADIUS * 2
}));

const zoneRect = computed(() => (props.zone ? zoneBounds(props.zone) : null));
const zoneContainment = computed(() => (props.zone ? containmentInZone(props.pose, props.zone) : null));

function movingPoint(segment: TurnSegment, rawAngle: number): Point {
  const pivotPoint = segment.pivot === "a" ? segment.from.a : segment.from.b;
  return poseAround(segment.pivot, pivotPoint, rawAngle)[segment.pivot === "a" ? "b" : "a"];
}

function arcPath(segment: TurnSegment, endRawAngle: number): string {
  const pivotPoint = segment.pivot === "a" ? segment.from.a : segment.from.b;
  const startRaw = segment.fromAngle;
  const steps = 28;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = startRaw + (endRawAngle - startRaw) * t;
    const u = angleVector(angle);
    points.push(segment.pivot === "a"
      ? { x: pivotPoint.x + u.x, y: pivotPoint.y + u.y }
      : { x: pivotPoint.x - u.x, y: pivotPoint.y - u.y });
  }
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(3)},${point.y.toFixed(3)}`).join(" ");
}

function validArc(segment: TurnSegment) {
  return arcPath(segment, segment.fromAngle + segment.direction * 45);
}

function blockedArc(segment: TurnSegment) {
  return segment.hitAngle === null ? null : arcPath(segment, segment.hitAngle);
}

function hitEndPoint(segment: TurnSegment): Point | null {
  if (segment.hitAngle === null || !segment.hit) return null;
  return movingPoint(segment, segment.hitAngle);
}

const planBlock = computed<{ segment: TurnSegment; hit: CollisionHit; endPoint: Point } | null>(() => {
  const segment = props.plan?.segments.find((item) => item.hit) ?? null;
  if (!segment?.hit) return null;
  const endPoint = hitEndPoint(segment);
  if (!endPoint) return null;
  return { segment, hit: segment.hit, endPoint };
});

const damageMarker = computed<{ hit: CollisionHit; endPoint: Point } | null>(() => {
  if (planBlock.value) return planBlock.value;
  const hit = props.translation?.hit;
  if (!hit) return null;
  return { hit, endPoint: props.pose[hit.end] };
});

const endLabel: Record<EndId, string> = { a: "A 玩家端", b: "B 伙伴端" };

function orientationKind(angle: number): "horizontal" | "vertical" | "diagonal" {
  const normalized = ((Math.round(angle / 45) * 45) % 180 + 180) % 180;
  if (normalized === 0) return "horizontal";
  if (normalized === 90) return "vertical";
  return "diagonal";
}
</script>

<template>
  <svg class="carry-layer" :viewBox="`-0.5 -0.5 ${columns} ${rows}`" preserveAspectRatio="none"
    role="img" aria-label="大型双格档案核心搬运层" data-carry-layer
    :data-zone-contained="zoneContainment?.inside ?? undefined"
    :data-zone-outside="zoneContainment?.outside.join(' ') || undefined">
    <defs>
      <linearGradient id="core-shell" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#e0f68e" />
        <stop offset="0.52" stop-color="#9fc777" />
        <stop offset="1" stop-color="#617d52" />
      </linearGradient>
      <pattern id="core-hatch" width="0.22" height="0.22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="0.22" height="0.22" fill="transparent" />
        <line x1="0" y1="0" x2="0" y2="0.22" stroke="#263326" stroke-width="0.05" opacity="0.45" />
      </pattern>
    </defs>

    <rect v-if="zoneRect" class="extract-zone-shape" data-extraction-zone
      :x="zoneRect.left" :y="zoneRect.top" :width="zoneRect.right - zoneRect.left"
      :height="zoneRect.bottom - zoneRect.top" rx="0.08" />
    <text v-if="zone" class="zone-label" :x="zone.x + zone.width / 2" :y="zone.y - 0.18"
      text-anchor="middle">严格撤离区</text>

    <g v-if="suggestion" class="suggestion-layer" data-turn-suggestion
      :data-pivot="suggestion.pivot" :data-direction="suggestion.direction">
      <path v-for="(segment, index) in suggestion.segments" :key="`suggest-arc-${index}`"
        class="turn-arc suggested" :d="validArc(segment)" />
      <g class="core-ghost suggested" :transform="`translate(${suggestion.committed.a.x + (suggestion.committed.b.x - suggestion.committed.a.x) / 2} ${suggestion.committed.a.y + (suggestion.committed.b.y - suggestion.committed.a.y) / 2}) rotate(${suggestion.committed.angle})`">
        <rect :x="coreRect.x" :y="coreRect.y" :width="coreRect.width" :height="coreRect.height" rx="0.18" />
        <line x1="-0.5" y1="0" x2="0.5" y2="0" />
      </g>
      <text class="suggest-label" data-suggestion-label
        :x="(suggestion.committed.a.x + suggestion.committed.b.x) / 2"
        :y="(suggestion.committed.a.y + suggestion.committed.b.y) / 2 - 0.72"
        text-anchor="middle">眼下可执行的 45° 转向</text>
    </g>

    <g v-if="plan" class="plan-layer" data-turn-plan :data-blocked="plan.blocked?.end ?? undefined">
      <template v-for="(segment, index) in plan.segments" :key="`plan-${index}`">
        <path v-if="segment.valid" class="turn-arc committed" :d="validArc(segment)" />
        <path v-else class="turn-arc blocked" :d="blockedArc(segment) ?? ''" />
        <g v-if="segment.valid" class="core-ghost committed"
          :transform="`translate(${(segment.to.a.x + segment.to.b.x) / 2} ${(segment.to.a.y + segment.to.b.y) / 2}) rotate(${segment.to.angle})`">
          <rect :x="coreRect.x" :y="coreRect.y" :width="coreRect.width" :height="coreRect.height" rx="0.18" />
        </g>
      </template>
    </g>

    <g class="core-actual" data-core :data-angle="pose.angle" :data-orientation="orientationKind(pose.angle)"
      :transform="`translate(${(pose.a.x + pose.b.x) / 2} ${(pose.a.y + pose.b.y) / 2}) rotate(${pose.angle})`">
      <rect class="core-shadow" :x="coreRect.x + 0.06" :y="coreRect.y + 0.08"
        :width="coreRect.width" :height="coreRect.height" rx="0.2" />
      <rect class="core-shell" :x="coreRect.x" :y="coreRect.y"
        :width="coreRect.width" :height="coreRect.height" rx="0.2" fill="url(#core-shell)" />
      <rect :x="coreRect.x" :y="coreRect.y" :width="coreRect.width" :height="coreRect.height"
        rx="0.2" fill="url(#core-hatch)" />
      <rect class="core-panel" x="-0.43" y="-0.25" width="0.86" height="0.5" rx="0.08" />
      <text class="core-text" x="0" y="0.1" text-anchor="middle">核心</text>
      <circle class="grip grip-a" cx="-0.5" cy="0" r="0.17" data-grip="a" />
      <circle class="grip grip-b" cx="0.5" cy="0" r="0.17" data-grip="b" />
    </g>

    <g v-if="showPlayer !== false" class="carry-token player-token-svg" data-carried-player
      :transform="`translate(${pose.a.x} ${pose.a.y})`">
      <title>玩家（A 端）</title>
      <circle r="0.31" />
      <text y="0.11" text-anchor="middle">我</text>
    </g>
    <g class="carry-token partner-token-svg" data-partner data-partner-id="carry-partner" :data-order="partnerOrder ?? 'wait'"
      :transform="`translate(${pose.b.x} ${pose.b.y})`">
      <title>搬运伙伴（B 端）</title>
      <circle r="0.31" />
      <text y="0.11" text-anchor="middle">伴</text>
    </g>

    <g v-if="damageMarker" class="collision-layer" data-collision-marker :data-end="damageMarker.hit.end">
      <rect class="blocked-cell" :x="damageMarker.hit.cell.x - 0.5" :y="damageMarker.hit.cell.y - 0.5"
        width="1" height="1" rx="0.08" />
      <circle class="hit-ring" :cx="damageMarker.endPoint.x" :cy="damageMarker.endPoint.y" r="0.39" />
      <path class="hit-cross"
        :d="`M${damageMarker.endPoint.x - 0.16},${damageMarker.endPoint.y - 0.16} L${damageMarker.endPoint.x + 0.16},${damageMarker.endPoint.y + 0.16} M${damageMarker.endPoint.x + 0.16},${damageMarker.endPoint.y - 0.16} L${damageMarker.endPoint.x - 0.16},${damageMarker.endPoint.y + 0.16}`" />
      <g :transform="`translate(${damageMarker.hit.cell.x + 0.18} ${damageMarker.hit.cell.y - 0.62})`">
        <rect class="end-tag-bg" x="-0.08" y="-0.28" width="1.78" height="0.38" rx="0.08" />
        <text class="end-tag" x="0" y="0">{{ endLabel[damageMarker.hit.end] }}碰障</text>
      </g>
    </g>
  </svg>
</template>
