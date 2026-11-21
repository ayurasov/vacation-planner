<script setup lang="ts">
// Кадровый учёт (v0.6.0, E60): кампания планирования и утверждение графика (форма Т-7),
// извещения о начале отпуска под подпись (ст. 123 ТК РФ).
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PlanningPanel from '@/components/PlanningPanel.vue';
import NoticesJournal from '@/components/NoticesJournal.vue';
import LoginJournal from '@/components/LoginJournal.vue'; // вкладка «Входы» (v1.2.0): журнал входов — под рукой кадровой службы
import AbsencePanel from '@/components/AbsencePanel.vue'; // вкладка «Отпуска» (v1.3.0): отзыв, Т-6, реестр переносов
import HelpLink from '@/components/common/HelpLink.vue';

const route = useRoute();
const router = useRouter();
const tab = ref<'planning' | 'notices' | 'logins' | 'absences'>(route.query.tab === 'notices' ? 'notices' : route.query.tab === 'logins' ? 'logins' : route.query.tab === 'absences' ? 'absences' : 'planning');
watch(tab, (t) => { void router.replace({ query: t === 'planning' ? {} : { tab: t } }); });
</script>

<template>
  <div class="page-narrow">
    <div class="view-header">
      <div>
        <div class="view-title">
          Кадровый учёт
          <HelpLink :topic="tab === 'planning' ? 'hrPlanning' : 'hrNotices'" />
        </div>
        <div class="view-subtitle">
          {{ tab === 'planning'
            ? 'График отпусков на год: планирование, утверждение, форма Т-7 (ст. 123 ТК РФ)'
            : tab === 'notices'
              ? 'Извещения о начале отпуска: не позднее чем за две недели, под подпись (ст. 123 ТК РФ)'
              : 'Журнал входов: попытки, блокировки, завершение сеансов (v1.2.0 — теперь в разделе кадровой службы)' }}
        </div>
      </div>
      <div class="segmented">
        <button
          type="button"
          :class="{ active: tab === 'planning' }"
          :aria-pressed="tab === 'planning'"
          @click="tab = 'planning'"
        >
          Планирование
        </button>
        <button
          type="button"
          :class="{ active: tab === 'notices' }"
          :aria-pressed="tab === 'notices'"
          @click="tab = 'notices'"
        >
          Извещения
        </button>
        <button
          type="button"
          :class="{ active: tab === 'logins' }"
          :aria-pressed="tab === 'logins'"
          @click="tab = 'logins'"
        >
          Входы
        </button>
        <button
          type="button"
          :class="{ active: tab === 'absences' }"
          :aria-pressed="tab === 'absences'"
          @click="tab = 'absences'"
        >
          Отпуска
        </button>
      </div>
    </div>

    <PlanningPanel v-if="tab === 'planning'" />
    <NoticesJournal v-else-if="tab === 'notices'" />
    <LoginJournal v-else-if="tab === 'logins'" />
    <AbsencePanel v-else />
  </div>
</template>
