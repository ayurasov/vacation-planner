<script setup lang="ts">
// Отпуска и переносы кадрового цикла (v1.3.0): поиск сотрудника, отзыв из отпуска (ст. 125 ТК РФ),
// приказ Т-6 по согласованной заявке и реестр сгорающих переносов (проверки ГИТ).
import { computed, onMounted, ref } from 'vue';
import { api, type CarryOverReport, type Employee, type Page, type VacationRequest } from '@/api/client';
import { useUiStore } from '@/stores/ui';
import { fmtDate, fmtNumber, fmtRange, localIso, plural } from '@/lib/dates';
import { kindLabel } from '@/lib/requests';
import AppIcon from '@/components/common/AppIcon.vue';
import EmptyState from '@/components/common/EmptyState.vue';

const ui = useUiStore();
const today = localIso(new Date());
const year = ref(Number(today.slice(0, 4)));

// ── Поиск сотрудника и его отпуска ──
const query = ref('');
const found = ref<Employee[]>([]);
const picked = ref<Employee | null>(null);
const vacations = ref<VacationRequest[]>([]);
const loading = ref(false);
const recallOpen = ref<VacationRequest | null>(null);
const recallFrom = ref('');
const recallComment = ref('');
const busyId = ref<number | null>(null);

const yearVacations = computed(() => vacations.value.filter((r) => r.start.startsWith(String(year.value))));

async function search(): Promise<void> {
  const q = query.value.trim();
  if (q.length < 2) { found.value = []; return; }
  loading.value = true;
  try {
    const page = await api.get<Page<Employee>>(`/employees?search=${encodeURIComponent(q)}&per_page=10`);
    found.value = page.items;
  } catch (e) {
    ui.error(e);
  } finally {
    loading.value = false;
  }
}

async function pick(e: Employee): Promise<void> {
  picked.value = e;
  found.value = [];
  query.value = e.name;
  await reload();
}

async function reload(): Promise<void> {
  if (!picked.value) return;
  loading.value = true;
  try {
    const page = await api.get<Page<VacationRequest>>(
      `/vacation-requests?scope=all&status=approved&employee=${picked.value.id}&per_page=100`,
    );
    vacations.value = page.items;
  } catch (e) {
    ui.error(e);
  } finally {
    loading.value = false;
  }
}

async function printT6(r: VacationRequest): Promise<void> {
  try {
    const blob = await api.download(`/reports/t6?request=${r.id}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `t6-${r.id}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
    ui.toast('Приказ Т-6 выгружен');
  } catch (e) {
    ui.error(e);
  }
}

function openRecall(r: VacationRequest): void {
  recallOpen.value = r;
  recallFrom.value = r.start < today ? today : r.start;
  recallComment.value = '';
}

async function recall(): Promise<void> {
  const r = recallOpen.value;
  if (!r) return;
  busyId.value = r.id;
  try {
    await api.post(`/vacation-requests/${r.id}/recall`, { from: recallFrom.value, comment: recallComment.value });
    ui.toast(`Отпуск сокращён с ${fmtDate(recallFrom.value)} — дни вернулись в баланс`);
    recallOpen.value = null;
    await reload();
    await loadCarry();
  } catch (e) {
    ui.error(e);
  } finally {
    busyId.value = null;
  }
}

// ── Реестр сгорающих переносов ──
const carry = ref<CarryOverReport | null>(null);
const carryLoading = ref(true);

async function loadCarry(): Promise<void> {
  carryLoading.value = true;
  try {
    carry.value = await api.get<CarryOverReport>(`/analytics/carry-over?year=${year.value}`);
  } catch (e) {
    ui.error(e);
  } finally {
    carryLoading.value = false;
  }
}

async function exportCarry(): Promise<void> {
  try {
    const blob = await api.download(`/reports/carry-over?year=${year.value}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `carry-over-${year.value}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
    ui.toast('Реестр переносов выгружен');
  } catch (e) {
    ui.error(e);
  }
}

onMounted(() => {
  void loadCarry();
});
</script>

<template>
  <div class="absence-grid">
    <section class="card">
      <div class="card-header">
        <span class="section-title">Отзыв и Т-6</span>
        <span class="soft small">по сотруднику</span>
      </div>
      <div class="card-body">
        <div class="field">
          <label for="abs-search">Сотрудник</label>
          <input
            id="abs-search"
            v-model="query"
            class="input"
            placeholder="ФИО или должность — минимум 2 символа"
            @input="search"
          >
          <ul
            v-if="found.length"
            class="suggest-list"
          >
            <li
              v-for="e in found"
              :key="e.id"
            >
              <button
                type="button"
                @click="pick(e)"
              >
                {{ e.name }}<span class="soft"> · {{ e.position ?? '—' }}</span>
              </button>
            </li>
          </ul>
        </div>

        <template v-if="picked">
          <p class="soft small">
            {{ picked.name }} · согласованные отпуска {{ year }}: {{ yearVacations.length }}
          </p>
          <EmptyState
            v-if="!yearVacations.length && !loading"
            icon="vacation"
            title="Согласованных отпусков нет"
            text="Отзыв и Т-6 доступны по согласованным отпускам года."
          />
          <div
            v-for="r in yearVacations"
            :key="r.id"
            class="vac-row"
          >
            <div>
              <strong>{{ fmtRange(r.start, r.end) }}</strong>
              <span class="soft small"> · {{ kindLabel(r) }}</span>
            </div>
            <div class="vac-actions">
              <button
                class="btn btn-sm"
                type="button"
                :disabled="busyId === r.id"
                title="Приказ по унифицированной форме (ОКУД 0301005)"
                @click="printT6(r)"
              >
                <AppIcon
                  name="download"
                  :size="13"
                /> Т-6
              </button>
              <button
                v-if="r.type === 'vacation' && r.end >= today"
                class="btn btn-sm btn-danger"
                type="button"
                :disabled="busyId === r.id"
                title="Отзыв с даты — только с согласия сотрудника (ст. 125 ТК РФ)"
                @click="openRecall(r)"
              >
                <AppIcon
                  name="undo"
                  :size="13"
                /> Отозвать
              </button>
            </div>
          </div>
        </template>
        <EmptyState
          v-else-if="!found.length"
          icon="team"
          title="Найдите сотрудника"
          text="Отзыв из отпуска и приказ Т-6 — по любой согласованной заявке."
        />
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <span class="section-title">Реестр переносов</span>
        <div class="year-nav">
          <button
            class="btn btn-sm"
            type="button"
            title="Реестр перенесённых дней книгой Excel — для проверок ГИТ"
            @click="exportCarry"
          >
            <AppIcon
              name="spreadsheet"
              :size="14"
            /> Excel
          </button>
          <button
            class="btn btn-icon btn-sm btn-ghost"
            type="button"
            aria-label="Предыдущий год"
            @click="year--; loadCarry()"
          >
            <AppIcon
              name="chevronLeft"
              :size="14"
            />
          </button>
          <strong>{{ year }}</strong>
          <button
            class="btn btn-icon btn-sm btn-ghost"
            type="button"
            aria-label="Следующий год"
            @click="year++; loadCarry()"
          >
            <AppIcon
              name="chevronRight"
              :size="14"
            />
          </button>
        </div>
      </div>
      <div class="card-body">
        <p class="soft small">
          Перенос действует {{ carry?.carryOverMonths ?? 12 }} мес. с начала года
          <template v-if="carry && carry.carryOverMonths < 12">
            — остаток сгорает {{ fmtDate(carry.burnDate) }}
          </template>. Проверки ГИТ — задолженность по ст. 124 ТК РФ.
        </p>
        <div
          v-if="carryLoading"
          class="skeleton"
          style="height: 64px"
        />
        <template v-else-if="carry">
          <EmptyState
            v-if="!carry.items.length"
            icon="check"
            title="Переносов нет"
            text="У всех сотрудников перенос использован или отсутствует."
          />
          <div
            v-else
            class="table-scroll scroll-thin"
          >
            <table class="data-table">
              <caption class="sr-only">
                Реестр перенесённых дней отпуска
              </caption>
              <thead>
                <tr>
                  <th scope="col">
                    Сотрудник
                  </th>
                  <th
                    scope="col"
                    class="num"
                  >
                    Перенос
                  </th>
                  <th
                    scope="col"
                    class="num"
                  >
                    Использовано
                  </th>
                  <th
                    scope="col"
                    class="num"
                  >
                    Сгорит
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in carry.items"
                  :key="row.employee"
                  :class="{ burn: row.burns > 0 }"
                >
                  <td>
                    {{ row.name }}
                    <span class="soft small">· {{ row.dept ?? 'без отдела' }}</span>
                  </td>
                  <td class="num">
                    {{ fmtNumber(row.carryOver) }}
                  </td>
                  <td class="num">
                    {{ fmtNumber(row.used) }}
                  </td>
                  <td class="num">
                    <strong v-if="row.burns">{{ fmtNumber(row.burns) }}</strong>
                    <span
                      v-else
                      class="soft"
                    >—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p
            v-if="carry.items.length"
            class="soft small"
          >
            {{
              carry.items.reduce((n, r) => n + r.burns, 0).toFixed(2)
            }}
            {{ plural(Math.round(carry.items.reduce((n, r) => n + r.burns, 0)), ['день сгорит', 'дня сгорят', 'дней сгорят']) }} суммарно
          </p>
        </template>
      </div>
    </section>
  </div>

  <div
    v-if="recallOpen"
    class="modal-overlay"
    @click.self="recallOpen = null"
  >
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recall-title"
    >
      <div class="modal-head">
        <div>
          <div
            id="recall-title"
            class="modal-title"
          >
            Отзыв из отпуска — {{ picked?.name }}
          </div>
          <div class="modal-sub">
            {{ fmtRange(recallOpen.start, recallOpen.end) }} сократится: отпуск останется до дня перед отзывом,
            дни вернутся в баланс. Требуется согласие сотрудника (ст. 125 ТК РФ).
          </div>
        </div>
      </div>
      <div class="modal-body">
        <div class="field">
          <label for="recall-from">Отзыв с даты</label>
          <input
            id="recall-from"
            v-model="recallFrom"
            type="date"
            class="input"
            :min="recallOpen.start"
            :max="recallOpen.end"
          >
        </div>
        <div class="field">
          <label for="recall-comment">Основание и согласие</label>
          <textarea
            id="recall-comment"
            v-model="recallComment"
            class="input"
            rows="3"
            maxlength="1000"
            placeholder="Например: производственная необходимость, согласие получено письменно 21.11.2026"
          />
          <span class="field-hint">Сотрудник увидит этот текст в уведомлении.</span>
        </div>
      </div>
      <div class="modal-actions">
        <button
          class="btn"
          type="button"
          @click="recallOpen = null"
        >
          Отмена
        </button>
        <button
          class="btn btn-danger"
          type="button"
          :disabled="recallComment.trim().length < 3 || busyId !== null"
          @click="recall"
        >
          Отозвать с {{ fmtDate(recallFrom) }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.absence-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 14px;
}

@media (max-width: 960px) {
  .absence-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.suggest-list {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.suggest-list button {
  display: block;
  width: 100%;
  text-align: left;
  padding: 8px 12px;
  background: var(--color-surface);
  border: 0;
  border-bottom: 1px solid var(--color-border);
  font: inherit;
  cursor: pointer;
}

.suggest-list button:hover {
  background: var(--color-surface-2);
}

.vac-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border);
}

.vac-row:last-child {
  border-bottom: 0;
}

.vac-actions {
  display: flex;
  gap: 6px;
  flex: none;
}

.year-nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

tr.burn td.num:last-child strong {
  color: var(--color-danger);
}
</style>
