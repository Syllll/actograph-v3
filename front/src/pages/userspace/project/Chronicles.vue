<template>
  <DPage>
    <template #header><project-header /></template>
    <div class="protocol-workspace q-px-md q-py-sm full-width">
      <h2 class="text-h6 q-mt-xs">{{ $t('projects.chronicles') }}</h2>
      <div v-if="!rows.length" class="column items-center q-pa-lg text-center">
        <q-icon name="mdi-bookshelf" size="64px" />
        <div class="text-h6">{{ $t('projects.emptyTitle') }}</div>
        {{ $t('projects.emptyHint') }}
        <q-btn
          icon="mdi-playlist-plus"
          :label="$t('projects.add')"
          class="protocol-cta-btn q-mt-md"
          outline
          color="accent"
          no-caps
          @click="editor = { mode: 'add', id: project.id }"
        />
      </div>
      <template v-else>
        <div class="row items-center q-gutter-sm q-mb-md">
          <q-btn
            icon="mdi-playlist-plus"
            :label="$t('projects.add')"
            class="protocol-cta-btn"
            outline
            color="accent"
            no-caps
            @click="editor = { mode: 'add', id: project.id }"
          />
          <q-btn
            icon="mdi-chart-line"
            :label="$t('projects.go_graph')"
            class="protocol-cta-btn"
            outline
            color="accent"
            no-caps
            @click="p.steps.value[2].go()"
          />
          <compare-by v-if="project.criteria.length" />
        </div>
        <p class="chronicles-hint">
          <template v-if="!project.criteria.length">{{ $t('projects.criteriaIntro') }}</template>
          <template v-else-if="example">{{ $t('projects.tags', { example }) }}</template>
          <template v-else>{{ $t('projects.tagsPlain') }}</template>
          <button type="button" class="chronicles-more" @click="criterionEditor = { id: '' }">
            {{ $t('projects.addCriterion') }}
          </button>
        </p>
        <div v-if="compact && project.criteria.length" class="row items-center q-gutter-xs q-mb-sm">
          <span class="chronicles-hint q-mr-xs">{{ $t('projects.criteria') }}</span>
          <q-btn
            v-for="c in project.criteria"
            :key="c.id"
            flat
            dense
            no-caps
            size="sm"
            icon-right="edit"
            :label="c.name"
            :aria-label="$t('projects.editCriterion', { name: c.name })"
            @click="criterionEditor = { id: c.id }"
          />
        </div>
        <q-markup-table flat bordered class="chronicles-table" :class="{ compact }">
          <thead>
            <tr>
              <th class="text-left">{{ $t('projects.chronicle') }}</th>
              <th class="text-left">{{ $t('projects.observedOn') }}</th>
              <th class="text-right">{{ $t('projects.duration') }}</th>
              <th v-for="c in project.criteria" :key="c.id" class="text-left">
                {{ c.name }}
                <q-btn
                  flat
                  dense
                  round
                  size="xs"
                  icon="edit"
                  color="grey-7"
                  :aria-label="$t('projects.editCriterion', { name: c.name })"
                  @click="criterionEditor = { id: c.id }"
                  ><q-tooltip>{{ $t('projects.editCriterion', { name: c.name }) }}</q-tooltip></q-btn
                >
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in rows" :key="o.observationId" :class="{ 'is-second': o.secondOf }">
              <td>
                <button class="chronicle-link" @click="p.openChronicle(o.observationId)">
                  <q-icon v-if="o.secondOf" name="mdi-subdirectory-arrow-right" />{{ o.source.name }}
                </button>
                <div v-if="unreadable.has(o.observationId)" class="text-weight-medium">
                  <q-icon name="warning" />{{ $t('projects.unreadable') }}
                </div>
                <div v-else-if="o.source.status !== 'ready'" class="text-weight-medium">
                  <q-icon name="warning" />{{ $t('projects.' + o.source.status) }}
                </div>
                <div v-if="o.secondOf" class="chronicles-second">
                  {{ $t('projects.second', { name: name(o.secondOf) }) }}
                </div>
                <div v-else-if="references.has(o.observationId)" class="chronicles-second">
                  {{ $t(o.status === 'ready' ? 'projects.isReference' : 'projects.isReferenceWaiting') }}
                </div>
              </td>
              <td>{{ date(o.source) }}</td>
              <td class="text-right">{{ fd(o.duration, false) }}</td>
              <td v-if="o.secondOf && project.criteria.length" :colspan="project.criteria.length" />
              <template v-else>
                <td v-for="c in project.criteria" :key="c.id">
                  <span v-if="compact && !o.values[c.id]" class="q-mr-xs">{{ c.name }}</span>
                  <project-value :attr="c" :value="o.values[c.id]" @pick="(v) => pick(o, c.id, v)" />
                </td>
              </template>
              <td>
                <chronicle-actions-menu :observation="o.source">
                  <template #before>
                    <template v-if="o.secondOf">
                      <q-item
                        clickable
                        v-close-popup
                        @click="p.save({ session: { reference: o.observationId, others: [o.secondOf] } })"
                      >
                        <q-item-section avatar><q-icon name="mdi-account-check-outline" /></q-item-section>
                        <q-item-section>{{ $t('projects.makeReference', { name: name(o.secondOf) }) }}</q-item-section>
                      </q-item>
                      <q-item
                        clickable
                        v-close-popup
                        @click="p.save({ separate: [o.secondOf, o.observationId] })"
                      >
                        <q-item-section avatar><q-icon name="mdi-call-split" /></q-item-section>
                        <q-item-section>{{ $t('projects.countApart') }}</q-item-section>
                      </q-item>
                    </template>
                    <q-item v-else-if="primary.length > 1" clickable v-close-popup @click="second(o)">
                      <q-item-section avatar><q-icon name="mdi-account-multiple-check" /></q-item-section>
                      <q-item-section>{{ $t('projects.secondOf') }}</q-item-section>
                    </q-item>
                  </template>
                </chronicle-actions-menu>
              </td>
            </tr>
          </tbody>
        </q-markup-table>
      </template>
    </div>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent } from 'vue';
import type { ProjectRow } from '@actograph/core';
import { compactWorkspace } from 'src/composables/use-drawer';
import { useProjects, editor } from 'src/composables/use-projects';
import { criterionEditor, project, view, unreadable } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { useI18n } from 'vue-i18n';
import { askDialog } from 'src/utils/dialog-promise';
import ProjectHeader from './ProjectHeader.vue';
import CompareBy from './CompareBy.vue';
import ProjectValue from './ProjectValue.vue';
import ChronicleActionsMenu from '../home/_components/my-observations/ChronicleActionsMenu.vue';
export default defineComponent({
  name: 'ProjectChroniclesPage',
  components: { ProjectHeader, CompareBy, ProjectValue, ChronicleActionsMenu },
  setup() {
    const p = useProjects(),
      { t } = useI18n();
    const format = useProjectFormat();
    const primary = computed(() => view.value.rows.filter((o) => !o.secondOf));
    const rows = computed(() =>
      primary.value.flatMap((o) => [o, ...view.value.rows.filter((s) => s.secondOf === o.observationId)])
    );
    const references = computed(() => new Set(rows.value.map((o) => o.secondOf)));
    function pick({ observationId }: ProjectRow, id: string, v: string | null) {
      void p.save(({ members }) => {
        const values = { ...members.find((m) => m.observationId === observationId)?.values };
        if (v) values[id] = v;
        else delete values[id];
        return { assignments: [{ observationId, values }] };
      });
    }
    async function second(o: ProjectRow) {
      const base = project.value;
      const items = primary.value
        .filter((x) => x !== o)
        .map((x) => ({ value: String(x.observationId), label: `${x.source.name} (${format.date(x.source)}, ${format.fd(x.duration, false)})` }));
      const id = await askDialog<string>({
        title: t('projects.secondOf'),
        message: t('projects.secondOfHint', { name: o.source.name }),
        cancel: t('dialogs.cancel'),
        options: {
          type: 'radio',
          model: '',
          items,
          isValid: (id) => !!id,
        },
      });
      if (id !== null)
        await p.save(
          { session: { reference: Number(id), others: [o.observationId] } },
          base
        );
    }
    return {
      p,
      project,
      rows,
      editor,
      unreadable,
      compact: compactWorkspace,
      example: computed(() => project.value.criteria[0]?.values[0]?.name ?? ''),
      primary,
      criterionEditor,
      references,
      second,
      pick,
      ...format,
    };
  },
});
</script>
<style lang="scss" scoped>
.protocol-cta-btn {
  background: var(--surface);
  border-radius: 0.5rem;
  font-weight: 500;
}
.chronicles-hint {
  margin: 0 0 8px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.chronicles-more {
  border: 0;
  background: none;
  padding: 4px 2px;
  font: inherit;
  font-weight: 600;
  color: var(--accent-text);
  cursor: pointer;
}
.chronicles-table {
  max-width: 1100px;
  td {
    font-size: 0.8125rem;
  }
}
@media (max-width: 1279px) {
  .chronicles-table {
    :deep(th),
    :deep(td) {
      padding: 6px 5px;
      white-space: normal;
    }
    :deep(td:nth-child(2)),
    :deep(td:nth-child(3)) {
      white-space: nowrap;
    }
  }
}
.chronicles-second {
  color: var(--text-muted);
}
.is-second td:first-child {
  padding-left: 28px;
}
.chronicle-link {
  background: none;
  border: 0;
  padding: 6px 0;
  font: inherit;
  font-weight: 500;
  color: var(--text-strong);
  cursor: pointer;
  text-align: left;
}
.chronicles-list .q-item {
  padding: 10px 8px 10px 12px;
}
.chronicles-table :deep(td) {
  overflow-wrap: anywhere;
  white-space: normal;
}
.compact :deep(tbody tr:hover td:before) {
  background: transparent !important;
}
.compact :deep(tbody td:first-child) {
  font-size: 0.875rem;
}
.compact :deep(tbody td:last-child) {
  display: flex;
  align-items: center;
}
.compact :deep(tbody td:nth-child(2)) {
  color: var(--text-muted);
}
.compact :deep(tbody tr) {
  position: relative;
  padding-right: 42px;
}
.compact :deep(tbody td:last-child) {
  position: absolute;
  top: 3px;
  right: 2px;
  flex-direction: column;
}
.compact :deep(tbody td:empty) {
  display: none;
}
.compact {
  :deep(thead) {
    display: none;
  }
  :deep(tr) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    height: auto;
    padding: 8px;
    border-bottom: 1px solid var(--line);
  }
  :deep(td) {
    height: auto;
    white-space: normal;
    border: none;
    padding: 4px;
  }
  :deep(td:first-child) {
    width: 100%;
  }
  :deep(td:last-child) {
    margin-left: auto;
  }
}
</style>
