<template>
  <DPage>
    <template #header><project-header /></template>
    <project-empty v-if="!view.rows.length" icon="mdi-chart-box-outline" />
    <div v-else class="statistics-workspace project-statistics fit column no-wrap relative-position">
      <div class="row items-center justify-between statistics-toolbar">
        <q-tabs
          v-model="tab"
          dense
          no-caps
          outside-arrows
          mobile-arrows
          class="project-tabs"
          active-color="primary"
          indicator-color="primary"
          align="left"
        >
          <q-tab v-for="key in tabs" :key="key" :name="key" :label="$t('projects.' + key)" />
        </q-tabs>
        <div class="row items-center no-wrap statistics-side">
          <compare-by v-if="tab !== 'agree'" />
          <q-btn flat dense icon="mdi-tune" :aria-label="$t('projects.settings')">
            <q-menu
              ><div class="column q-pa-md">
                <q-checkbox
                  v-for="key in settings"
                  :key="key"
                  :model-value="project.settings[key]"
                  :label="$t(key === 'includePauses' ? 'projects.pauses' : 'projects.gaps')"
                  @update:model-value="setSetting(key, $event)"
                />
                <div class="text-caption statistics-hint">{{ $t('projects.gapsHint') }}</div></div
            ></q-menu>
          </q-btn>
          <q-btn
            flat
            dense
            no-caps
            icon="mdi-download"
            :label="compact ? undefined : $t('projects.exportData')"
            :aria-label="$t('projects.exportData')"
            class="q-mr-sm"
          >
            <q-menu
              ><q-list
                ><q-item v-for="f in formats" :key="f" clickable v-close-popup @click="download(f)"
                  ><q-item-section>{{ f === 'xlsx' ? 'Excel' : 'CSV' }}</q-item-section></q-item
                ></q-list
              ></q-menu
            >
          </q-btn>
        </div>
      </div>
      <q-separator />
      <div class="col scroll q-pa-md">
        <div class="column statistics-cards">
          <template v-if="tab !== 'agree'">
            <div v-if="sameTime" class="unset" role="status">
              <span class="col">{{ $t('projects.sameTimeStats') }}</span>
              <q-btn flat dense no-caps :label="$t('projects.specify')" @click="sameTimeOpen = true" />
            </div>
            <div v-for="c in causes" :key="c.status" class="unset" role="status">
              <span class="col">{{ c.text }}</span>
              <q-btn
                flat
                dense
                no-caps
                :label="
                  $t(
                    c.status === 'unset'
                      ? 'compare.sortNow'
                      : c.status.startsWith('second')
                      ? 'projects.seeAgreement'
                      : 'projects.open'
                  )
                "
                @click="c.go"
              />
            </div>
          </template>
          <div v-if="!view.groups.length && tab !== 'agree'" class="text-center q-pa-lg">
            {{ $t('projects.emptyStats') }}
          </div>
          <overview-panel v-else-if="tab === 'general'" @open="open" />
          <template v-else>
            <stat-card v-if="tab === 'agree' && !hasSecond" data-testid="no-second">
              <p>{{ $t('projects.noSecond') }}</p>
              <q-btn
                outline
                no-caps
                color="accent"
                :label="$t('projects.saySameSession')"
                @click="saySameSession"
              />
            </stat-card>
            <template v-else>
              <div
                v-if="categories.length > 1 && categories.length <= FEW"
                class="cat-pick"
                role="group"
                :aria-label="$t(chooseLabel)"
              >
                <span aria-hidden="true">{{ $t(chooseLabel) }}</span>
                <q-btn
                  v-for="c in choices"
                  :key="c.value"
                  no-caps
                  outline
                  rounded
                  :label="c.label"
                  :class="{ 'cat-pick__on': c.value === chosen }"
                  :aria-pressed="c.value === chosen"
                  @click="key = c.value"
                />
              </div>
              <stat-card v-else-if="categories.length > 1">
                <q-select
                  :model-value="chosen"
                  :label="$t(tab === 'advanced' ? chooseLabel : 'projects.choose')"
                  dense
                  outlined
                  emit-value
                  map-options
                  :options="choices"
                  @update:model-value="key = $event"
                />
              </stat-card>
              <p v-if="!categories.length">{{ $t('projects.noData') }}</p>
              <category-list
                v-else-if="tab === 'category'"
                :key="cat?.key ?? ''"
                :categories="cat ? [cat] : categories"
              />
              <p v-else-if="!cat">{{ $t('projects.chooseHint_' + tab) }}</p>
              <agreement-panel v-else-if="tab === 'agree'" :category="cat.key" />
              <transitions-panel
                v-else-if="tab === 'cuts'"
                :key="cat.key + cat.codes.map((n) => n.key).join()"
                :cat="cat"
              />
              <conditions-panel v-else :cat="cat" />
            </template>
            <q-expansion-item dense icon="mdi-help-circle-outline" :label="$t('projects.how')"
              ><p class="note q-pa-md">{{ $t('projects.' + help[tab]) }}</p></q-expansion-item
            >
          </template>
          <p v-if="view.smallSample && tab !== 'agree'" class="note">{{ messages.PROJECT_SMALL_SAMPLE }}</p>
        </div>
      </div>
      <q-banner v-if="isStudentAccess" dense rounded class="student-stats-notice q-ma-sm">{{
        $t('licenseUi.studentStatsNotice')
      }}</q-banner>
    </div>
  </DPage>
</template>
<script lang="ts">
import type { ProjectRow } from '@actograph/core';
import { computed, defineComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { editor, useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { compactWorkspace } from 'src/composables/use-drawer';
import { view, project, snapshot, sameTimeOpen, useProjectData } from 'src/composables/use-projects/data';
import { useLicense } from 'src/composables/use-license';
import { exportStatistics } from './statistics/export';
import ProjectEmpty from './ProjectEmpty.vue';
import ProjectHeader from './ProjectHeader.vue';
import CompareBy from './CompareBy.vue';
import StatCard from './statistics/StatCard.vue';
import OverviewPanel from './statistics/OverviewPanel.vue';
import AgreementPanel from './statistics/AgreementPanel.vue';
import CategoryList from './statistics/CategoryList.vue';
import ConditionsPanel from './statistics/ConditionsPanel.vue';
import TransitionsPanel from './statistics/TransitionsPanel.vue';
/** Up to this many categories, all of them are shown as buttons. */
const FEW = 6;
/** Tabs that also count the observables that have no duration. */
const EVENTS = new Set(['category', 'advanced']);
export default defineComponent({
  name: 'ProjectStatisticsPage',
  components: {
    ProjectHeader,
    ProjectEmpty,
    CompareBy,
    StatCard,
    OverviewPanel,
    CategoryList,
    TransitionsPanel,
    ConditionsPanel,
    AgreementPanel,
  },
  setup() {
    const p = useProjectData(),
      { locale, t } = useI18n(),
      router = useRouter(),
      projects = useProjects(),
      format = useProjectFormat(),
      { isStudentAccess } = useLicense();
    const tab = ref('general'),
      key = ref('');
    const categories = computed(() =>
      view.value.protocol.categories.filter(
        (c) => c.codes.length && (EVENTS.has(tab.value) || c.kind === 'continuous')
      )
    );
    // No choice yet: all of them where they can be read together. Nothing is chosen for
    // the user elsewhere, unless there is only one category to look at.
    const cat = computed(
      () => categories.value.find((c) => c.key === key.value) ?? (categories.value.length === 1 ? categories.value[0] : undefined)
    );
    const help: Record<string, string> = {
      category: 'why',
      cuts: 'whyCuts',
      advanced: 'whyCond',
      agree: 'whyAgree',
    };
    const download = (format: 'csv' | 'xlsx') =>
      exportStatistics(project.value.name, view.value, format, isStudentAccess.value, locale.value).catch(
        p.report
      );
    return {
      ...p,
      project,
      view,
      compact: compactWorkspace,
      help,
      tab,
      key,
      categories,
      FEW,
      chooseLabel: computed(() =>
        tab.value === 'advanced' ? 'statisticsUi.step1Title' : 'projects.chooseShort'
      ),
      // '' : no category in particular.
      chosen: computed(() => cat.value?.key ?? (tab.value === 'category' ? '' : undefined)),
      choices: computed(() => [
        ...(tab.value === 'category' ? [{ value: '', label: t('projects.allCategories') }] : []),
        ...categories.value.map((c) => ({ value: c.key, label: c.name })),
      ]),
      hasSecond: computed(() => view.value.rows.some((o) => o.status === 'second')),
      saySameSession: () => (editor.value = { mode: 'compare', id: project.value.id, kind: 'duo' }),
      cat,
      isStudentAccess,
      sameTimeOpen,
      sameTime: computed(() => !!snapshot.value?.duplicates.length),
      download,
      formats: ['xlsx', 'csv'] as const,
      settings: ['includePauses', 'includeSessionGaps'] as const,
      setSetting: (key: keyof typeof project.value.settings, value: boolean) =>
        p.save(({ settings }) => ({ settings: { ...settings, [key]: value } })),
      tabs: ['general', 'category', 'cuts', 'advanced', 'agree'],
      open: (id: string) => {
        key.value = id;
        tab.value = 'category';
      },
      // One line per cause, with the names that matter and a way to act on them.
      causes: computed(() => {
        const rows = view.value.rows.filter((o) => o.status !== 'ready');
        const causeOf = (o: ProjectRow) =>
          o.status === 'second' && rows.some((r) => r.observationId === o.secondOf) ? 'secondWaiting' : o.status;
        const order = ['second', 'secondWaiting', 'unset', 'unfinished', 'empty', 'parcours'] as const;
        return order.flatMap((status) => {
          const list = rows.filter((o) => causeOf(o) === status);
          if (!list.length) return [];
          const ids = list.map((o) => o.observationId);
          return [
            {
              status,
              text: t('projects.cause_' + status, { names: format.nameList(ids) }, list.length),
              go: () =>
                status.startsWith('second')
                  ? (tab.value = 'agree')
                  : status === 'unset'
                  ? projects.goTo('groups')
                  : projects.openChronicle(ids[0]),
            },
          ];
        });
      }),
    };
  },
});
</script>
<style lang="scss">
// In a menu, so outside of the workspace.
.statistics-hint {
  max-width: 280px;
  padding-left: 40px;
  color: var(--text-muted);
}
// Not scoped, for the panels: these rules stay loaded when the user leaves this page. Under
// `.statistics-workspace`, also on the page of a chronicle, they emptied its charts.
.project-statistics {
  .statistics-toolbar {
    flex-shrink: 0;
    min-height: 40px;
  }
  .project-tabs {
    min-width: 0;
    max-width: 100%;
  }
  .statistics-side {
    flex: 1 1 auto;
    justify-content: flex-end;
    gap: 8px;
    padding: 2px 0 2px 16px;
    // On its own line, the choice starts on the left like the rest of the page.
    .compare-by {
      margin-right: auto;
    }
  }
  .cat-pick {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    > span {
      margin-right: 4px;
      font-weight: 600;
    }
    .q-btn {
      min-height: 40px;
      padding: 0 16px;
      color: var(--text-strong);
      overflow-wrap: anywhere;
      &::before {
        border-color: var(--control);
      }
    }
    .cat-pick__on {
      color: var(--accent-text);
      font-weight: 600;
      &::before {
        border: 2px solid var(--accent-text);
      }
    }
  }

  .unset {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    flex-shrink: 0;
    padding: 6px 12px 6px 16px;
    background: var(--notice-bg);
    color: var(--notice-text);
    border-bottom: 1px solid var(--notice-line);
    font-size: 0.875rem;
    line-height: 1.4;
    // The sentence keeps its width; the link goes below it when there is no room.
    > span {
      flex: 1 1 260px;
      min-width: 0;
    }
    .q-btn {
      max-width: 100%;
      margin-left: -8px;
      text-align: left;
      .q-btn__content {
        text-align: left;
        white-space: normal;
        text-decoration: underline;
      }
    }
  }
  .statistics-cards {
    gap: 16px;
    flex-wrap: nowrap;
    > * {
      flex: none;
    }
    // A card that wraps its column is measured too high when its content wraps as well.
    .column {
      flex-wrap: nowrap;
    }
  }
  .statistics-cards .q-card .fit {
    height: auto !important;
  }
  .statistics-cards .q-card .column > .col {
    flex: none;
  }
  .scroll-x {
    overflow-x: auto;
  }
  .note {
    margin: 0 0 6px;
    font-size: 0.8125rem;
    line-height: 1.45;
    color: var(--text-muted);
    max-width: 780px;
  }
  .how {
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .chart-title {
    margin: 0 0 4px;
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1.4;
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .field {
    flex: 1 1 260px;
    max-width: 560px;
  }
  .field--short {
    flex: 0 1 180px;
  }
  .codings {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px;
    .q-field__native > span {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  }
  .big {
    font-size: 1.75rem;
    font-weight: 600;
    line-height: 1.2;
  }
  .agree {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 6px 12px;
    align-items: center;
  }
  .agree__name {
    font-size: 0.8125rem;
    max-width: 130px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .agree-table th.text-right {
    white-space: nowrap;
  }
  .agree-facts {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-muted);
  }
  .agree__band {
    width: 100%;
    height: 26px;
    border-radius: 2px;
  }
  @media (max-width: 1023px) {
    .project-tabs {
      width: 100%;
    }
    .statistics-side {
      width: 100%;
      justify-content: space-between;
      padding: 4px 4px 4px 8px;
      border-top: 1px solid var(--line);
    }
  }
  .student-stats-notice {
    background: var(--notice-bg);
    color: var(--notice-text);
  }
  .statistics-cards {
    overflow-wrap: anywhere;
  }
}
</style>
