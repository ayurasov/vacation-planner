<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useUiStore } from '@/stores/ui';
import { vDialog } from '@/directives/dialog';

const ui = useUiStore();
const comment = ref('');
const commentEl = ref<HTMLTextAreaElement | null>(null);

const needComment = computed(() => (ui.confirm?.commentMin ?? 0) > 0);
const canConfirm = computed(() => !needComment.value || comment.value.trim().length >= (ui.confirm?.commentMin ?? 0));

watch(() => ui.confirm, async (c) => {
  comment.value = '';
  if (c?.commentMin) {
    await nextTick();
    commentEl.value?.focus();
  }
});
</script>

<template>
  <div
    v-if="ui.confirm"
    class="modal-overlay"
    @click.self="ui.answer(false)"
  >
    <div
      v-dialog="() => ui.answer(false)"
      class="modal"
      role="dialog"
      aria-modal="true"
    >
      <div class="modal-head">
        <div>
          <div class="modal-title">
            {{ ui.confirm.title }}
          </div>
          <div
            v-if="ui.confirm.text"
            class="modal-sub"
          >
            {{ ui.confirm.text }}
          </div>
        </div>
      </div>
      <div
        v-if="needComment"
        class="modal-body"
      >
        <div class="field">
          <label for="confirm-comment">{{ ui.confirm.commentLabel ?? 'Комментарий' }}</label>
          <div
            v-if="ui.confirm.commentPresets?.length"
            class="comment-presets"
          >
            <button
              v-for="p in ui.confirm.commentPresets"
              :key="p"
              type="button"
              class="preset"
              @click="comment = p"
            >
              {{ p }}
            </button>
          </div>
          <textarea
            id="confirm-comment"
            ref="commentEl"
            v-model="comment"
            class="input"
            rows="3"
            maxlength="1000"
          />
          <span class="field-hint">Не короче {{ ui.confirm.commentMin }} символов — сотрудник увидит этот текст.</span>
        </div>
      </div>
      <div class="modal-actions">
        <button
          class="btn"
          type="button"
          @click="ui.answer(false)"
        >
          Отмена
        </button>
        <button
          class="btn"
          :class="ui.confirm.danger ? 'btn-danger' : 'btn-primary'"
          type="button"
          :disabled="!canConfirm"
          @click="ui.answer(true, comment.trim())"
        >
          {{ ui.confirm.confirmLabel ?? 'Подтвердить' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Шаблоны комментария (v1.2.0): частые причины — в один клик, текст можно дополнить */
.comment-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.preset {
  border: 1px solid var(--color-border);
  background: var(--color-surface-2);
  color: var(--color-text);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}

.preset:hover {
  border-color: var(--color-primary);
}
</style>
