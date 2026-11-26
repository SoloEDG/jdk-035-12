<script setup lang="ts">
import { Footprints, Play, RotateCcw, RotateCw, UserCheck } from "lucide-vue-next";
import type { EndId, PartnerOrder, TurnDirection, TurnPlan } from "../model/core";

defineProps<{
  partnerOrder: PartnerOrder;
  finished: boolean;
  blockedEnd?: EndId | null;
  notice?: string | null;
  suggestion?: TurnPlan | null;
}>();

const emit = defineEmits<{
  follow: [];
  turn: [payload: { pivot: EndId; direction: TurnDirection; increments: 1 | 2 }];
  executeSuggestion: [];
}>();

function turn(pivot: EndId, direction: TurnDirection, increments: 1 | 2) {
  emit("turn", { pivot, direction, increments });
}
</script>

<template>
  <div class="carry-controls" data-carry-controls>
    <button type="button" class="follow-button" data-follow-command :aria-pressed="partnerOrder === 'follow'"
      :disabled="finished" @click="emit('follow')">
      <UserCheck :size="15" />
      {{ partnerOrder === "follow" ? "伙伴跟随中（仅听玩家指令）" : "向搬运伙伴发出跟随命令 (F)" }}
    </button>
    <button type="button" class="suggestion-execute" data-execute-suggestion
      :disabled="finished || partnerOrder !== 'follow' || !suggestion"
      :title="suggestion ? `执行以${suggestion.pivot === 'a' ? '玩家/A' : '伙伴/B'}端为轴的可行 45° 转向` : '当前没有安全的 45° 转向'"
      @click="emit('executeSuggestion')">
      <Play :size="14" />执行绿色可行转向
    </button>

    <fieldset class="turn-group" :disabled="finished || partnerOrder !== 'follow'">
      <legend>核心转向（按 45° 姿态停靠；90° 遇阻会停在对角姿态）</legend>
      <div class="turn-buttons">
        <button type="button" data-turn="a-left-90" title="以玩家/A 端为轴，左转 90°，遇下一段阻挡时停在 45°"
          @click="turn('a', -1, 2)"><RotateCcw :size="15" />绕我左转90°</button>
        <button type="button" data-turn="a-right-90" title="以玩家/A 端为轴，右转 90°，遇下一段阻挡时停在 45°"
          @click="turn('a', 1, 2)"><RotateCw :size="15" />绕我右转90°</button>
        <button type="button" data-turn="b-left-90" title="以伙伴/B 端为轴，左转 90°，遇下一段阻挡时停在 45°"
          @click="turn('b', -1, 2)"><RotateCcw :size="15" />绕伙伴左转90°</button>
        <button type="button" data-turn="b-right-90" title="以伙伴/B 端为轴，右转 90°，遇下一段阻挡时停在 45°"
          @click="turn('b', 1, 2)"><RotateCw :size="15" />绕伙伴右转90°</button>
        <button type="button" class="half-turn" data-turn="a-left-45" @click="turn('a', -1, 1)">
          <Footprints :size="14" />A轴左45°
        </button>
        <button type="button" class="half-turn" data-turn="a-right-45" @click="turn('a', 1, 1)">
          <Footprints :size="14" />A轴右45°
        </button>
        <button type="button" class="half-turn" data-turn="b-left-45" @click="turn('b', -1, 1)">
          <Footprints :size="14" />B轴左45°
        </button>
        <button type="button" class="half-turn" data-turn="b-right-45" @click="turn('b', 1, 1)">
          <Footprints :size="14" />B轴右45°
        </button>
      </div>
    </fieldset>

    <p class="carry-notice" data-carry-notice :data-blocked-end="blockedEnd ?? undefined" aria-live="polite">
      <template v-if="blockedEnd">{{ blockedEnd === "a" ? "A（玩家）端" : "B（伙伴）端" }}扫掠碰障；已停在最后一个合法姿态。</template>
      <template v-else-if="notice">{{ notice }}</template>
      <template v-else>绿色虚影是当前姿态真正可执行的一次 45° 转向；红色标记指出碰障端。</template>
    </p>
  </div>
</template>
