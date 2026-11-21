<script setup lang="ts">
// Календарь месяца «Моего отпуска» (v1.2.0, эпик 7): телефон — вместо нечитаемой ленты Ганта.
// Свой отпуск виден цветом, праздники — точкой, клик по свободному дню открывает заявку с этой даты.
import { computed } from 'vue';
import { monthGrid, type DayKind } from '@/lib/monthgrid';
import { MONTHS, localIso } from '@/lib/dates';
import AppIcon from '@/components/common/AppIcon.vue';

const props = defineProps<{
  year: number;
  month: number;
  statuses: Map<string, DayKind>;
  holidays: Set<string>;
}>();
const emit = defineEmits<{ prev: []; next: []; pick: [iso: string] }>();

const today = localIso(new Date());
const weeks = computed(() => monthGrid(props.year, props.month));
const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

function cls(iso: string, inMonth: boolean): string[] {
  const out = ['mc-day'];
  if (!inMonth) out.push('mc-out');
  const k = props.statuses.get(iso);
  if (k) out.push(`mc-${k}`);
  if (props.holidays.has(iso) || [5, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay())) out.push('mc-weekend');
  if (iso === today) out.push('mc-today');
  return out;
}
</script>

<template>
  <div class="mcal">
    <div class="mcal-nav">
      <button
        type="button"
        class="btn btn-icon btn-sm btn-ghost"
        aria-label="Предыдущий месяц"
        @click="emit('prev')"
      >
        <AppIcon
          name="chevronLeft"
          :size="15"
        />
      </button>
      <strong class="mcal-title">{{ MONTHS[month] }} {{ year }}</strong>
      <button
        type="button"
        class="btn btn-icon btn-sm btn-ghost"
        aria-label="Следующий месяц"
        @click="emit('next')"
      >
        <AppIcon
          name="chevronRight"
          :size="15"
        />
      </button>
    </div>
    <div
      class="mcal-grid"
      role="grid"
      :aria-label="`Календарь отпусков: ${MONTHS[month]} ${year}`"
    >
      <span
        v-for="w in WEEKDAYS"
        :key="w"
        class="mc-wd"
      >{{ w }}</span>
      <template
        v-for="(week, wi) in weeks"
        :key="wi"
      >
        <button
          v-for="c in week"
          :key="c.iso"
          type="button"
          :class="cls(c.iso, c.inMonth)"
          :disabled="!c.inMonth"
          :title="statuses.get(c.iso)
            ? (statuses.get(c.iso) === 'approved' ? 'Отпуск согласован' : statuses.get(c.iso) === 'pending' ? 'Ожидает решения' : 'Отпуск по уходу за ребёнком')
            : (holidays.has(c.iso) ? 'Праздничный день' : c.iso === today ? 'Сегодня — нажмите, чтобы запланировать с этого дня' : 'Нажмите, чтобы запланировать отпуск с этого дня')"
          :aria-label="`${c.day} ${MONTHS[month]}${statuses.get(c.iso) ? ': ' + (statuses.get(c.iso) === 'approved' ? 'отпуск согласован' : 'ожидает решения') : ''}`"
          @click="c.inMonth && !statuses.get(c.iso) && emit('pick', c.iso)"
        >
          {{ c.day }}
          <i
            v-if="holidays.has(c.iso)"
            class="mc-hol"
          />
        </button>
      </template>
    </div>
    <div class="mcal-legend">
      <span><i class="sw mc-s-approved" />согласован</span>
      <span><i class="sw mc-s-pending" />на согласовании</span>
      <span><i class="sw mc-s-hol" />праздник</span>
    </div>
  </div>
</template>

<style scoped>
.mcal-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 8px;
}

.mcal-title {
  font-size: 15px;
}

.mcal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
}

.mc-wd {
  text-align: center;
  font-size: 11px;
  color: var(--color-text-soft);
  padding-bottom: 2px;
}

.mc-day {
  position: relative;
  aspect-ratio: 1;
  max-height: 52px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm, 8px);
  background: none;
  font: inherit;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
  cursor: pointer;
  padding: 0;
}

.mc-day:disabled {
  cursor: default;
}

.mc-out {
  opacity: 0.3;
}

.mc-weekend:not(.mc-approved):not(.mc-pending):not(.mc-maternity) {
  color: var(--color-text-soft);
}

.mc-today {
  border-color: var(--color-primary);
  font-weight: 700;
}

.mc-approved {
  background: color-mix(in srgb, var(--status-vacation, #4f7cff) 30%, transparent);
  font-weight: 650;
}

.mc-pending {
  background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--status-pending, #d08a1e) 30%, transparent) 0 4px, transparent 4px 8px);
}

.mc-maternity {
  background: color-mix(in srgb, var(--status-maternity, #8e6bd6) 30%, transparent);
}

.mc-hol {
  position: absolute;
  right: 5px;
  bottom: 4px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--color-danger, #d01e23);
}

.mcal-legend {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  padding-top: 10px;
  font-size: 13.5px; /* крупнее: находка живого ревью — мелкая легенда не читалась */
  color: var(--color-text);
}

.mcal-legend .sw {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  margin-right: 4px;
  vertical-align: -1px;
}

.mc-s-approved {
  background: color-mix(in srgb, var(--status-vacation, #4f7cff) 40%, transparent);
}

.mc-s-pending {
  background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--status-pending, #d08a1e) 40%, transparent) 0 3px, transparent 3px 6px);
}

.mc-s-hol {
  border-radius: 50%;
  background: var(--color-danger, #d01e23);
  width: 6px;
  height: 6px;
}
</style>
