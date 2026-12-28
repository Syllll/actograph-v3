<template>
  <DPage>
    <template #header><project-header /></template>
    <div class="groups q-pa-md full-width">
      <header class="groups__head">
        <div class="col">
          <h2>{{ title }}</h2>
          <p>
            {{
              $t(
                a.kind === 'none' || a.kind === 'duo'
                  ? 'compare.savedHint'
                  : 'compare.arrangeHint'
              )
            }}
          </p>
        </div>
        <div class="groups__go">
          <q-btn
            outline
            no-caps
            color="accent"
            icon="mdi-swap-horizontal"
            :label="
              $t(together ? 'compare.compareGroups' : 'compare.changeQuestion')
            "
            @click="editor = { mode: 'compare', id: project.id }"
          />
          <q-btn
            v-if="together && canOrder"
            outline
            no-caps
            color="accent"
            icon="mdi-swap-vertical"
            :label="$t('compare.orderChange')"
            @click="ordering = true"
          />
          <q-btn
            unelevated
            no-caps
            class="gt-xs bg-accent-strong text-white"
            :icon="together ? 'mdi-chart-timeline' : 'mdi-compare-horizontal'"
            :label="$t(a.kind === 'none' ? 'compare.seeAll' : 'compare.see')"
            @click="p.goTo('compare')"
          />
        </div>
      </header>
      <board
        live
        existing
        :a="a"
        :all="all"
        :pairs="pairs"
        :loading="loading"
        :can-undo="canUndo"
        :order="order"
        @change="change"
        @undo="undo"
        @need="load"
        @open="(id: number) => p.openChronicle(id)"
        @copy="saveAsObservation"
      />
      <order-dialog v-model="ordering" />
    </div>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  arrangementOf,
  projectKind,
  type Arrangement,
  type Project,
  type ProjectCandidate,
} from '@actograph/core';
import { projectService } from '@services/projects/index.service';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import { editor, useProjects } from 'src/composables/use-projects';
import {
  current,
  project,
  snapshot,
  unreadable,
} from 'src/composables/use-projects/data';
import ProjectHeader from '../ProjectHeader.vue';
import { useArrangeWords, useBoard, useBoardSave } from './use-board';
import { useCandidates } from './candidates';
import Board from './Board.vue';
import OrderDialog from '../OrderDialog.vue';

/** A session with one chronicle, or without a counted one, cannot be saved as such.
 * Keep it while the application is open. */
const drafts = new Map<
  number,
  { revision: string; a: Arrangement; past: Arrangement[] }
>();
export default defineComponent({
  name: 'ProjectGroupsPage',
  components: { ProjectHeader, Board, OrderDialog },
  setup() {
    const { t } = useI18n(),
      p = useProjects(),
      words = useArrangeWords(),
      save = useBoardSave(words);
    const { saveAsObservation } = useChronicleActions();
    const { a, past, canUndo, start, change, undo } = useBoard(words, store);
    let pending = 0;
    let revision = '';
    let criterion: string | null = null;
    function read(from: Project) {
      revision = from.revision;
      const draft = drafts.get(from.id);
      criterion = from.groupBy;
      if (draft?.revision === revision) start(draft.a, draft.past);
      else start(arrangementOf(from, projectKind(from), words));
    }
    async function store(after: Arrangement, before: Arrangement) {
      const { id } = project.value;
      pending++;
      const { asShown } = await save(after, before, criterion);
      if (--pending || current.value?.id !== id) return;
      if (!asShown) read(project.value);
      revision = project.value.revision;
      drafts.set(id, { revision, a: a.value, past: past.value });
    }
    read(project.value);
    // Changed by something else than these gestures.
    watch(
      () => current.value?.revision,
      (next) => {
        if (current.value && !pending && next !== revision) read(current.value);
      }
    );

    const { candidates, loading, load } = useCandidates(
      () => projectService.candidates(),
      p.report
    );
    /** The chronicles are only seen together, without groups. */
    const together = computed(() => projectKind(project.value) === 'none');
    return {
      p,
      a,
      together,
      ordering: ref(false),
      canOrder: computed(
        () => project.value.members.filter((m) => !m.secondOf).length > 1
      ),
      order: computed(() => project.value.members.map((m) => m.observationId)),
      project,
      editor,
      canUndo,
      // "Different situations" stays in the project. The menu of the chronicle changes it.
      change: (next: Arrangement) =>
        change(
          next,
          next.apart.length > a.value.apart.length &&
            Object.keys(next.second).length ===
              Object.keys(a.value.second).length
        ),
      undo,
      load,
      loading,
      saveAsObservation,
      title: computed(
        () =>
          (a.value.kind !== 'duo' &&
            project.value.criteria.find((c) => c.id === project.value.groupBy)
              ?.name) ||
          t(together.value ? 'projects.chronicles' : 'compare.arrange')
      ),
      pairs: computed(() =>
        (snapshot.value?.duplicates ?? []).map((d): [number, number] => [
          d.sourceId,
          d.mergedId,
        ])
      ),
      all: computed(() => [
        ...new Map(
          [
            ...candidates.value,
            ...(snapshot.value?.chronicles ?? []).map((o) => ({
              ...o,
              unreadable: unreadable.value.has(o.id),
            })),
          ].map((o) => [o.id, o])
        ).values(),
      ]),
    };
  },
});
</script>
<style lang="scss" scoped>
.groups {
  max-width: 1400px;
}
.groups__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 16px;
  margin-bottom: 14px;
  > .col {
    min-width: min(320px, 100%);
  }
  h2 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: normal;
  }
  p {
    margin: 2px 0 0;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
}
.groups__go {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  .q-btn {
    min-height: 40px;
    font-weight: 500;
  }
}
</style>
