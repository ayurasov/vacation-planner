<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { api, type Balance, type Employee, type OrgSettings, type VacationRequest } from '@/api/client';
import { useCalendarStore } from '@/stores/calendar';
import { useAuthStore } from '@/stores/auth';
import { addDays, calendarDays, fmtDate, fmtDayRanges, fmtNumber, holidaysIn, localIso, plural, vacationDays } from '@/lib/dates';
import AppIcon from '@/components/common/AppIcon.vue';
import SuggestPanel from '@/components/SuggestPanel.vue';
import { vDialog } from '@/directives/dialog';

/**
 * Диалог заявки. Режимы:
 *  - создание за себя;
 *  - создание за подчинённого (employees передан) — заявка сразу согласована;
 *  - перенос (editing передан) — PATCH, согласованный отпуск уходит на согласование с прежними датами.
 */
const props = defineProps<{
  balance?: Balance | null;
  editing?: VacationRequest | null;
  employees?: Employee[];
  /** Стартовая дата от календаря месяца (v1.2.0, эпик 7): клик по свободному дню. */
  initialStart?: string | null;
}>();
const emit = defineEmits<{ close: []; saved: [VacationRequest] }>();

const calendar = useCalendarStore();
const auth = useAuthStore();
const today = localIso(new Date());
/** Прошедшие даты разрешены только администратору (сервер проверяет то же). */
const minDate = computed(() => (auth.isAdmin ? undefined : today));
const start = ref(props.initialStart ?? props.editing?.start ?? '');
// v1.3.0: вид отсутствия. По клику календаря (initialStart) — всегда отпуск.
const absenceType = ref<'vacation' | 'sick' | 'unpaid' | 'study' | 'donor'>(props.editing?.type === 'vacation' || !props.editing ? 'vacation' : 'vacation');
const ABSENCE_OPTIONS = [
  { value: 'vacation', label: 'Ежегодный отпуск' },
  { value: 'sick', label: 'Больничный' },
  { value: 'unpaid', label: 'Без содержания' },
  { value: 'study', label: 'Учебный отпуск' },
  { value: 'donor', label: 'Донорские дни' },
] as const;
const end = ref(props.editing?.end ?? '');
const comment = ref(props.editing?.comment ?? '');
const employeeId = ref<number | null>(props.employees?.length === 1 ? props.employees[0].id : null);
const holidays = ref<Set<string>>(new Set());
const settings = ref<OrgSettings | null>(null);
const busy = ref(false);
const error = ref('');
const suggestOpen = ref(false);

function pickSuggestion(s: string, e: string): void {
  start.value = s;
  end.value = e;
  suggestOpen.value = false;
}

const forSubordinate = computed(() => !!props.employees?.length);
const isMove = computed(() => !!props.editing);
const valid = computed(() => !!start.value && !!end.value && start.value <= end.value && (!forSubordinate.value || !!employeeId.value));

const total = computed(() => (valid.value ? calendarDays(start.value, end.value) : 0));
const inPeriodHolidays = computed(() => (valid.value ? holidaysIn(start.value, end.value, holidays.value) : []));
const days = computed(() => (valid.value ? vacationDays(start.value, end.value, holidays.value) : 0));

/**
 * Баланс года выбранных дат, а не года страницы (v1.2.0). В декабрьской кампании
 * сотрудник планирует следующий год, глядя на текущий: блокировка «не хватает
 * дней» по балансу прошедшего года вводила в заблуждение. Догружаем баланс
 * нужного года; не удалось — считаем по показанному, как раньше.
 */
const startYear = computed(() => (start.value ? Number(start.value.slice(0, 4)) : null));
const otherYearBalance = ref<Balance | null>(null);
watch(startYear, async (y) => {
  otherYearBalance.value = null;
  if (!y || forSubordinate.value || !props.balance || props.balance.year === y) return;
  try {
    const meId = auth.me!.employee.id;
    otherYearBalance.value = await api.get<Balance>(`/employees/${meId}/balance?year=${y}`);
  } catch { /* нет доступа к балансу года — подсказка по показанному году */ }
});
const activeBalance = computed((): Balance | null | undefined =>
  otherYearBalance.value && startYear.value !== props.balance?.year ? otherYearBalance.value : props.balance);

/** Доступно с учётом заявок на согласовании; при переносе прежние даты освобождаются. */
const available = computed(() => {
  const b = activeBalance.value ?? null;
  if (!b || forSubordinate.value) return null;
  let a = b.remaining - b.pending;
  if (props.editing) a += vacationDays(props.editing.start, props.editing.end, holidays.value);
  return Math.round(a * 100) / 100;
});
const after = computed(() => (available.value === null ? null : Math.round((available.value - days.value) * 100) / 100));
const overLimit = computed(() => after.value !== null && after.value < 0);
const blocked = computed(() => overLimit.value && settings.value?.limitPolicy === 'hard');

function preset(n: number): void {
  if (!start.value) start.value = addDays(today, 14);
  end.value = addDays(start.value, n - 1);
}

watch(start, (s) => {
  if (s && end.value && end.value < s) end.value = s;
});

// Праздники всех лет периода: отпуск через Новый год считает и январские праздники, в каком бы
// порядке ни выбирали даты (до v0.5.0 они грузились только при смене первого дня)
watch([start, end], async ([s, e]) => {
  if (!s) return;
  const from = Number(s.slice(0, 4));
  const to = e && e >= s ? Number(e.slice(0, 4)) : from;
  const sets = await Promise.all(Array.from({ length: to - from + 1 }, (_, i) => calendar.holidays(from + i)));
  holidays.value = new Set(sets.flatMap((x) => [...x]));
}, { immediate: true });

onMounted(async () => {
  try {
    settings.value = await api.get<OrgSettings>('/settings');
  } catch { /* политика лимита — подсказка, не обязательна */ }
});

async function submit(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const body = { start: start.value, end: end.value, comment: comment.value.trim() || undefined, ...(absenceType.value !== 'vacation' ? { type: absenceType.value } : {}) };
    const saved = isMove.value
      ? await api.patch<VacationRequest>(`/vacation-requests/${props.editing!.id}`, body)
      : await api.post<VacationRequest>('/vacation-requests', { ...body, ...(employeeId.value ? { employee: employeeId.value } : {}) });
    emit('saved', saved);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div
    class="modal-overlay"
    @click.self="emit('close')"
  >
    <form
      v-dialog="() => emit('close')"
      class="modal modal-wide"
      role="dialog"
      aria-modal="true"
      @submit.prevent="submit"
    >
      <div class="modal-head">
        <div>
          <div class="modal-title">
            {{ isMove ? 'Перенос отпуска' : forSubordinate ? 'Отпуск сотрудника' : 'Новая заявка на отпуск' }}
          </div>
          <div class="modal-sub">
            <template v-if="isMove">
              Сейчас: {{ fmtDate(editing!.start) }} – {{ fmtDate(editing!.end) }}. Новые даты уйдут на согласование.
            </template>
            <template v-else-if="forSubordinate">
              Оформляется руководителем — сразу согласован.
            </template>
            <template v-else>
              Заявка уйдёт руководителю на согласование.
            </template>
          </div>
        </div>
        <button
          class="btn btn-icon btn-ghost"
          type="button"
          aria-label="Закрыть"
          @click="emit('close')"
        >
          <AppIcon
            name="close"
            :size="16"
          />
        </button>
      </div>

      <div class="modal-body">
        <div
          v-if="error"
          class="banner banner-error"
          role="alert"
        >
          <AppIcon
            name="warning"
            :size="15"
          /> <span>{{ error }}</span>
        </div>

        <div
          v-if="forSubordinate"
          class="field"
        >
          <label for="v-emp">Сотрудник</label>
          <select
            id="v-emp"
            v-model="employeeId"
            class="input"
            required
          >
            <option
              :value="null"
              disabled
            >
              Выберите сотрудника
            </option>
            <option
              v-for="e in employees"
              :key="e.id"
              :value="e.id"
            >
              {{ e.name }}
            </option>
          </select>
        </div>

        <div class="suggest-toggle">
          <button
            type="button"
            class="btn btn-sm"
            :class="{ 'btn-primary': suggestOpen }"
            :disabled="forSubordinate && !employeeId"
            @click="suggestOpen = !suggestOpen"
          >
            <AppIcon
              name="vacation"
              :size="14"
            /> {{ suggestOpen ? 'Скрыть подбор' : 'Подобрать лучшие даты' }}
          </button>
          <span class="soft small">с учётом отпусков коллег и праздников</span>
        </div>
        <SuggestPanel
          v-if="suggestOpen"
          :employee-id="forSubordinate ? employeeId : null"
          :initial-days="balance && !balance.hasFourteenDayStretch ? 14 : 7"
          @pick="pickSuggestion"
        />

        <div class="field-row">
          <div class="field">
            <label for="v-start">Первый день</label>
            <input
              id="v-start"
              v-model="start"
              type="date"
              class="input"
              :min="minDate"
              required
            >
          </div>
          <div class="field">
            <label for="v-end">Последний день</label>
            <input
              id="v-end"
              v-model="end"
              type="date"
              class="input"
              :min="start || minDate"
              required
            >
          </div>

          <div
            v-if="!isMove && !forSubordinate"
            class="field"
          >
            <label for="v-type">Вид отсутствия</label>
            <select
              id="v-type"
              v-model="absenceType"
              class="input"
              :disabled="!!initialStart"
            >
              <option
                v-for="t in ABSENCE_OPTIONS"
                :key="t.value"
                :value="t.value"
              >
                {{ t.label }}
              </option>
            </select>
            <span
              v-if="absenceType !== 'vacation'"
              class="field-hint"
            >Не расходует дни отпуска; прикладывайте документ — кадровая служба увидит его в комментарии.</span>
          </div>
        </div>
        <div class="presets">
          <span class="muted small">Быстро:</span>
          <button
            v-for="n in [7, 14, 28]"
            :key="n"
            type="button"
            class="btn btn-sm"
            @click="preset(n)"
          >
            {{ n }} {{ plural(n, ['день', 'дня', 'дней']) }}
          </button>
        </div>

        <div
          v-if="valid"
          class="preview"
        >
          <div class="preview-main">
            <span class="preview-num">{{ days }}</span>
            <span>{{ plural(days, ['день', 'дня', 'дней']) }} отпуска</span>
          </div>
          <div class="preview-lines">
            <div>
              <span>Календарных дней</span><strong>{{ total }}</strong>
            </div>
            <div v-if="inPeriodHolidays.length">
              <span>Праздники — не в счёт отпуска</span>
              <strong>{{ inPeriodHolidays.length }}</strong>
            </div>
            <div v-if="after !== null">
              <span>Останется после заявки{{ activeBalance && startYear && props.balance && startYear !== props.balance.year ? ` (${startYear})` : '' }}</span>
              <strong :class="{ danger: overLimit }">{{ fmtNumber(after) }}</strong>
            </div>
          </div>
          <div
            v-if="inPeriodHolidays.length"
            class="holiday-list"
          >
            <AppIcon
              name="info"
              :size="13"
            />
            {{ fmtDayRanges(inPeriodHolidays) }} — нерабочие праздничные дни продлевают отпуск (ТК РФ, ст. 120).
          </div>
        </div>

        <div
          v-if="overLimit"
          class="banner"
          :class="blocked ? 'banner-error' : 'banner-warning'"
        >
          <AppIcon
            name="warning"
            :size="15"
          />
          <span v-if="blocked">Не хватает дней: доступно {{ fmtNumber(available!) }}. Сократите период — по правилам организации превышать остаток нельзя.</span>
          <span v-else>Дней больше, чем доступно ({{ fmtNumber(available!) }}). Заявку можно отправить — решение примет руководитель.</span>
        </div>
        <div
          v-if="valid && total >= 14"
          class="banner banner-success"
        >
          <AppIcon
            name="check"
            :size="15"
          /> <span>Часть отпуска не короче 14 дней — требование ТК РФ (ст. 125) выполняется.</span>
        </div>

        <div class="field">
          <label for="v-comment">Комментарий для руководителя <span class="soft">(необязательно)</span></label>
          <textarea
            id="v-comment"
            v-model="comment"
            class="input"
            rows="2"
            maxlength="1000"
            placeholder="Например: семейная поездка, билеты уже куплены"
          />
        </div>
      </div>

      <div class="modal-actions">
        <button
          class="btn"
          type="button"
          @click="emit('close')"
        >
          Отмена
        </button>
        <button
          class="btn btn-primary"
          type="submit"
          :disabled="busy || !valid || blocked"
        >
          {{ busy ? 'Отправляем…' : isMove ? 'Отправить перенос' : forSubordinate ? 'Оформить' : 'Отправить на согласование' }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.suggest-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.presets {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: -4px 0 14px;
  flex-wrap: wrap;
}

.preview {
  border: 1px solid var(--color-border);
  background: var(--color-surface-2);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  margin-bottom: 14px;
}

.preview-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--color-primary-dark);
  font-weight: 600;
}

.preview-num {
  font-size: 26px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--color-primary);
}

.preview-lines {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
}

.preview-lines div {
  display: flex;
  justify-content: space-between;
  color: var(--color-text-muted);
}

.preview-lines strong {
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.preview-lines strong.danger {
  color: var(--color-danger);
}

.holiday-list {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--color-border);
  font-size: 12px;
  color: var(--color-text-muted);
}

.holiday-list .app-icon {
  margin-top: 2px;
  color: var(--color-primary);
}
</style>
