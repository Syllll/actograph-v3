<template>
  <DPage>
    <template #header><project-header /></template>
    <div class="protocol-workspace q-px-md q-py-sm full-width">
      <h2 class="text-h6 q-mt-xs">{{ $t('projects.chronicles') }}</h2>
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
          :disable="!rows.length"
          @click="p.steps.value[2].go()"
        />
        <compare-by v-if="project.criteria.length" />
      </div>
      <div v-if="!rows.length" class="column items-center q-pa-lg text-center">
        <q-icon name="mdi-bookshelf" size="64px" />
        <div class="text-h6">{{ $t('projects.emptyTitle') }}</div>
        {{ $t('projects.emptyHint') }}
      </div>
      <p class="chronicles-hint">
        <template v-if="project.criteria.length">{{ $t('projects.tags') }}</template>
        <button type="button" class="chronicles-more" @click="editId = ''">
          {{ $t('projects.addCriterion') }}
        </button>
        <q-btn
          v-for="c in project.criteria"
          :key="c.id"
          flat
          dense
          no-caps
          icon="edit"
          :label="c.name"
          @click="editId = c.id"
        />
      </p>
      <criterion-editor v-if="editId !== null" :id="editId" @close="editId = null" />
      <q-markup-table v-if="rows.length" flat bordered class="chronicles-table" :class="{ compact }">
        <thead>
          <tr>
            <th v-for="key in ['chronicle', 'observedOn', 'duration']" :key="key" class="text-left">
              {{ $t('projects.' + key) }}
            </th>
            <th v-for="c in project.criteria" :key="c.id" class="text-left">{{ c.name }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in rows" :key="o.observationId">
            <td>
              <button class="chronicle-link" @click="p.openChronicle(o.observationId)">
                <q-icon v-if="o.secondOf" name="mdi-subdirectory-arrow-right" />{{ o.source.name }}
              </button>
              <div v-if="o.source.status !== 'ready'" class="text-weight-medium">
                <q-icon name="warning" />{{ $t('projects.' + o.source.status) }}
              </div>
              <div v-if="o.secondOf">{{ $t('projects.second', { name: name(o.secondOf) }) }}</div>
            </td>
            <td>{{ date(o.source) }}</td>
            <td>{{ fd(o.duration) }}</td>
            <td v-for="c in project.criteria" :key="c.id">
              <template v-if="!o.secondOf"
                ><span v-if="compact" class="q-mr-xs">{{ c.name }}</span>
                <project-value :attr="c" :value="o.values[c.id]" @pick="(v) => pick(o, c.id, v)"
              /></template>
            </td>
            <td>
              <q-btn
                v-if="!references.has(o.observationId) && rows.length > 1"
                flat
                dense
                round
                icon="mdi-account-multiple-check"
                :aria-label="$t('projects.secondOf')"
                @click="second(o)"
                ><q-tooltip>{{ $t('projects.secondOf') }}</q-tooltip></q-btn
              >
              <chronicle-actions-menu :observation="o.source" />
            </td>
          </tr>
        </tbody>
      </q-markup-table>
    </div>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, ref } from 'vue';
import type { ProjectRow } from '@actograph/core';
import { compactWorkspace } from 'src/composables/use-drawer';
import { useProjects, editor } from 'src/composables/use-projects';
import { project, view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { useI18n } from 'vue-i18n';
import { askDialog } from 'src/utils/dialog-promise';
import ProjectHeader from './ProjectHeader.vue';
import CompareBy from './CompareBy.vue';
import CriterionEditor from './CriterionEditor.vue';
import ProjectValue from './ProjectValue.vue';
import ChronicleActionsMenu from '../home/_components/my-observations/ChronicleActionsMenu.vue';
export default defineComponent({
  name: 'ProjectChroniclesPage',
  components: { ProjectHeader, CompareBy, CriterionEditor, ProjectValue, ChronicleActionsMenu },
  setup() {
    const p = useProjects(),
      { t } = useI18n();
    const primary = computed(() => view.value.rows.filter((o) => !o.secondOf));
    const rows = computed(() =>
      primary.value.flatMap((o) => [o, ...view.value.rows.filter((s) => s.secondOf === o.observationId)])
    );
    const references = computed(() => new Set(rows.value.map((o) => o.secondOf)));
    function pick(o: ProjectRow, id: string, v: string | null) {
      const values = { ...o.values };
      if (v) values[id] = v;
      else delete values[id];
      void p.save({ assignments: [{ observationId: o.observationId, values }] });
    }
    async function second(o: ProjectRow) {
      const base = project.value;
      const items = primary.value
        .filter((x) => x !== o)
        .map((x) => ({ value: String(x.observationId), label: x.source.name }));
      const id = await askDialog<string>({
        title: t('projects.secondOf'),
        message: o.source.name,
        cancel: t('dialogs.cancel'),
        options: {
          type: 'radio',
          model: String(o.secondOf ?? 0),
          items: [{ value: '0', label: t('projects.primary') }, ...items],
        },
      });
      if (id !== null)
        await p.save(
          { assignments: [{ observationId: o.observationId, secondOf: Number(id) || null }] },
          base
        );
    }
    return {
      p,
      project,
      rows,
      editor,
      compact: compactWorkspace,
      editId: ref<string | null>(null),
      references,
      second,
      pick,
      ...useProjectFormat(),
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
