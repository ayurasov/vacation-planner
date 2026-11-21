<script setup lang="ts">
// История заявки (v1.4.0, эпик «Продуманность»): кто, когда и что решал — сотрудник
// не ждёт вслепую. Данные — GET /vacation-requests/{id} (history уже отдаётся сервером).
import { onMounted, ref } from 'vue';
import { api, type VacationRequest } from '@/api/client';
import { fmtDateTime } from '@/lib/dates';
import AppIcon from '@/components/common/AppIcon.vue';

const props = defineProps<{ requestId: number; employeeName: string }>();
const emit = defineEmits<{ close: [] }>();

const history = ref<NonNullable<VacationRequest['history']>>([]);
const start = ref('');
const end = ref('');
const loading = ref(true);
const error = ref('');

const ACTION: Record<string, { label: string; icon: string }> = {
  created: { label: 'создал заявку', icon: 'plus' },
  'created+approved': { label: 'оформил отпуск', icon: 'check' },
  approved: { label: 'согласовал', icon: 'check' },
  rejected: { label: 'отклонил', icon: 'close' },
  recalled: { label: 'оформил отзыв из отпуска', icon: 'undo' },
  cancelled: { label: 'отменил заявку', icon: 'close' },
  updated: { label: 'изменил заявку', icon: 'edit' },
  'deletion-requested': { label: 'запросил удаление', icon: 'trash' },
  escalated: { label: 'передал выше по сроку', icon: 'clock' },
};

onMounted(async () => {
  try {
    const r = await api.get<VacationRequest>(`/vacation-requests/${props.requestId}`);
    history.value = r.history ?? [];
    start.value = r.start;
    end.value = r.end;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div
    class="modal-overlay"
    @click.self="emit('close')"
  >
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rh-title"
    >
      <div class="modal-head">
        <div>
          <div
            id="rh-title"
            class="modal-title"
          >
            История заявки — {{ employeeName }}
          </div>
          <div class="modal-sub">
            Кто и когда решал: сотрудник видит путь заявки, а не ждёт вслепую.
          </div>
        </div>
        <button
          type="button"
          class="btn btn-icon btn-ghost"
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
          v-if="loading"
          class="skeleton"
          style="height: 96px"
        />
        <p
          v-else-if="error"
          class="banner banner-error"
        >
          {{ error }}
        </p>
        <p
          v-else-if="!history.length"
          class="soft"
        >
          Событий пока нет.
        </p>
        <ol
          v-else
          class="timeline"
        >
          <li
            v-for="(e, i) in history"
            :key="i"
          >
            <span class="tl-dot"><AppIcon
              :name="ACTION[e.action]?.icon ?? 'more'"
              :size="12"
            /></span>
            <div class="tl-body">
              <div>
                <strong>{{ e.actor === null ? 'Система' : 'Участник' }}</strong>
                {{ ACTION[e.action]?.label ?? e.action }}
              </div>
              <div
                v-if="e.comment"
                class="tl-comment"
              >
                «{{ e.comment }}»
              </div>
              <div class="soft small">
                {{ fmtDateTime(e.ts) }}
              </div>
            </div>
          </li>
        </ol>
      </div>
      <div class="modal-actions">
        <button
          class="btn"
          type="button"
          @click="emit('close')"
        >
          Закрыть
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.timeline li {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.tl-dot {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
  color: var(--color-text-soft);
}

.tl-body {
  min-width: 0;
}

.tl-comment {
  margin-top: 2px;
  padding: 6px 10px;
  background: var(--color-surface-2);
  border-left: 3px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  font-size: 13px;
}

.tl-body .soft {
  margin-top: 2px;
}
</style>
