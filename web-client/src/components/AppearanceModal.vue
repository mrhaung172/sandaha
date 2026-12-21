<template>
  <div class="modal-mask" @click.self="$emit('close')">
    <section class="modal surface theme-modal" role="dialog" aria-modal="true" aria-label="外观风格">
      <div class="modal-head">
        <h3>外观风格</h3>
        <button class="btn-text" @click="$emit('close')">完成</button>
      </div>

      <!-- 实时预览条：使用当前选中的桌面 + 扑克 + 字牌样式 -->
      <div class="theme-preview">
        <div class="tp-felt" aria-hidden="true"></div>
        <div class="tp-stage">
          <div v-if="focus !== 'paohuzi'" class="tp-group tp-poker">
            <PlayingCard :card-id="16" :width="40" />
            <PlayingCard :card-id="38" :width="40" />
            <PlayingCard :card-id="58" :width="40" />
            <PlayingCard :card-id="74" :width="40" />
          </div>
          <div v-if="focus !== 'sandaha'" class="tp-group tp-tiles">
            <span class="ph-tile red">二</span>
            <span class="ph-tile">伍</span>
            <span class="ph-tile red">拾</span>
          </div>
        </div>
      </div>

      <div class="theme-sections">
        <div class="theme-sec">
          <div class="ts-label">桌面</div>
          <div class="theme-grid">
            <button
              v-for="t in TABLE_THEMES"
              :key="t.id"
              type="button"
              class="theme-opt"
              :class="{ active: settings.tableTheme === t.id }"
              :aria-pressed="settings.tableTheme === t.id"
              @click="pickTable(t.id)"
            >
              <span class="to-swatch" :style="{ background: t.swatch, borderColor: t.rim }"></span>
              <span>{{ t.name }}</span>
            </button>
          </div>
        </div>

        <div v-if="focus !== 'paohuzi'" class="theme-sec">
          <div class="ts-label">扑克牌面</div>
          <div class="theme-grid">
            <button
              v-for="p in POKER_THEMES"
              :key="p.id"
              type="button"
              class="theme-opt"
              :class="{ active: settings.pokerTheme === p.id }"
              :aria-pressed="settings.pokerTheme === p.id"
              @click="pickPoker(p.id)"
            >
              <span class="to-card" :class="'pk-' + p.id" aria-hidden="true">
                <b>A</b><i>♥</i>
              </span>
              <span>{{ p.name }}</span>
            </button>
          </div>
        </div>

        <div v-if="focus !== 'sandaha'" class="theme-sec">
          <div class="ts-label">字牌牌面</div>
          <div class="theme-grid">
            <button
              v-for="z in PAOHUZI_THEMES"
              :key="z.id"
              type="button"
              class="theme-opt"
              :class="{ active: settings.paohuziTheme === z.id }"
              :aria-pressed="settings.paohuziTheme === z.id"
              @click="pickPaohuzi(z.id)"
            >
              <span class="to-tile" :class="'pz-' + z.id" aria-hidden="true">柒</span>
              <span>{{ z.name }}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  PAOHUZI_THEMES,
  POKER_THEMES,
  TABLE_THEMES,
  settings,
  type PaohuziTheme,
  type PokerTheme,
  type TableTheme
} from '../game/settings'
import { sfx } from '../game/audio'
import PlayingCard from './PlayingCard.vue'

withDefaults(
  defineProps<{
    /** 'all' 显示全部；在具体牌桌内只展示当前玩法相关的牌面与桌面 */
    focus?: 'all' | 'sandaha' | 'paohuzi'
  }>(),
  { focus: 'all' }
)
defineEmits<{ (e: 'close'): void }>()

function pickTable(id: TableTheme) {
  settings.value.tableTheme = id
  sfx.play('click')
}
function pickPoker(id: PokerTheme) {
  settings.value.pokerTheme = id
  sfx.play('click')
}
function pickPaohuzi(id: PaohuziTheme) {
  settings.value.paohuziTheme = id
  sfx.play('click')
}
</script>
