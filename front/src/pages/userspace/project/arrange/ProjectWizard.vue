<template>
  <q-dialog
    :model-value="opened"
    :maximized="compact"
    class="actograph-dialog"
    no-backdrop-dismiss
    @update:model-value="close"
  >
    <q-card
      class="wizard column no-wrap"
      :class="{ 'wizard--wide': step === 2, 'wizard--ask': step === 1 }"
      role="document"
      :aria-label="
        $t(
          !live
            ? 'compare.newProject'
            : shown === 'none'
            ? 'compare.compareGroups'
            : 'compare.changeQuestion'
        )
      "
    >
      <header class="wizard__head">
        <q-btn
          v-if="step === 2"
          flat
          round
          icon="mdi-arrow-left"
          :disable="saving"
          :aria-label="$t('compare.back')"
          @click="go(1)"
        />
        <div class="col">
          <div class="wizard__step">
            {{ live ? project?.name : $t('compare.newProject') }} ·
            {{ $t('compare.step', { n: step }) }}
          </div>
          <h2 ref="heading" tabindex="-1">{{ $t('compare.' + title) }}</h2>
        </div>
        <q-btn
          flat
          round
          icon="mdi-close"
          :disable="saving"
          :aria-label="$t('compare.close')"
          @click="close"
        />
      </header>

      <div v-if="step === 1" class="wizard__body col scroll">
        <section
          v-if="live && (prepared.length || dropped.length)"
          class="wizard__prepared"
        >
          <h3>{{ $t('compare.prepared') }}</h3>
          <div v-for="c in prepared" :key="c.id" class="prepared">
            <button
              type="button"
              class="choice"
              :disabled="saving"
              :aria-current="c.id === project?.groupBy || undefined"
              @click="reopen(c.id)"
            >
              <span class="choice__text">
                <b>{{ c.name }}</b>
                <span>{{ c.groups }}</span>
                <span v-if="c.id === project?.groupBy" class="choice__now">{{
                  $t('compare.currentOne')
                }}</span>
              </span>
              <q-icon name="mdi-chevron-right" size="22px" />
            </button>
            <q-btn
              flat
              round
              icon="mdi-delete-outline"
              class="prepared__drop"
              :disable="saving"
              :aria-label="$t('compare.dropCompare', { name: c.name })"
              @click="drop(c)"
              ><q-tooltip>{{ $t('compare.dropCompareOk') }}</q-tooltip></q-btn
            >
          </div>
          <div class="wizard__dropped">
            <span role="status">{{
              dropped.length
                ? $t('compare.droppedCompare', { name: dropped[0].name })
                : ''
            }}</span>
            <q-btn
              v-if="dropped.length"
              ref="undoDrop"
              flat
              no-caps
              color="accent"
              icon="mdi-undo"
              :label="$t('compare.undoLast')"
              :disable="saving"
              @click="restore"
            />
          </div>
        </section>
        <section
          v-for="part in parts"
          :key="part.title"
          class="wizard__part"
          :aria-label="$t('compare.' + part.title)"
        >
          <h3>{{ $t('compare.' + part.title) }}</h3>
          <button
            v-for="k in part.kinds"
            :key="k"
            type="button"
            class="choice"
            :disabled="saving"
            @click="choose(k)"
          >
            <q-icon :name="ICONS[k]" size="26px" class="choice__icon" />
            <span class="choice__text">
              <b>{{ $t('compare.' + k) }}</b>
              <span>{{ $t('compare.' + k + 'Hint') }}</span>
              <span v-if="k === shown" class="choice__now">{{
                $t('compare.currentOne')
              }}</span>
            </span>
          </button>
        </section>
        <p class="wizard__later">{{ $t('compare.askHint') }}</p>
      </div>

      <div v-else class="wizard__body col scroll">
        <q-input
          v-if="!live"
          v-model="name"
          outlined
          dense
          maxlength="256"
          class="wizard__name"
          :label="$t('compare.projectName')"
        />
        <p>{{ $t('compare.' + lead) }}</p>
        <board
          :a="a"
          :all="all"
          :pairs="pairs"
          :loading="loading"
          :existing="live"
          :can-undo="canUndo"
          :order="live ? order : undefined"
          @change="change"
          @undo="undo"
          @need="load"
        />
      </div>

      <footer v-if="step === 2" class="wizard__foot">
        <span id="wizard-why" class="col" role="status">{{ blocked }}</span>
        <q-btn
          unelevated
          no-caps
          class="wizard__go bg-accent-strong text-white"
          aria-describedby="wizard-why"
          :disable="!!blocked"
          :loading="saving"
          :label="$t(a.kind === 'none' ? 'compare.seeAll' : 'compare.see')"
          @click="submit"
        />
      </footer>
    </q-card>
  </q-dialog>
</template>
<script lang="ts">
import {
  computed,
  defineComponent,
  nextTick,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import {
  arrangementEdit,
  arrangementOf,
  arrangementProblem,
  emptyArrangement,
  projectKind,
  PROJECT_KINDS,
  type Arrangement,
  type Project,
  type ProjectCandidate,
  type ProjectCriterion,
  type ProjectKind,
} from '@actograph/core';
import { projectService } from '@services/projects/index.service';
import { compactWorkspace } from 'src/composables/use-drawer';
import { editor, useProjects } from 'src/composables/use-projects';
import { current, snapshot } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { confirmDialog } from 'src/utils/dialog-promise';
import { trackOpenEditor } from 'src/utils/open-editors';
import {
  MAX_CHRONICLES,
  comparisonBack,
  put,
  samePeriodPairs,
  withMembers,
  withoutComparison,
} from './board';
import { useArrangeWords, useBoard, useBoardSave } from './use-board';
import { useCandidates } from './candidates';
import { wholeOrder } from '../order';
import Board from './Board.vue';

const ICONS = {
  avant: 'mdi-swap-horizontal-bold',
  gens: 'mdi-account-group-outline',
  lieux: 'mdi-map-marker-multiple-outline',
  moment: 'mdi-clock-time-four-outline',
  duo: 'mdi-account-multiple-check-outline',
  none: 'mdi-chart-timeline',
};
/** What the user wants to do: see the chronicles, or compare them. */
const PARTS = [
  { title: 'partTogether', kinds: ['none'] as const },
  {
    title: 'partCompare',
    kinds: PROJECT_KINDS.filter((k) => k !== 'none'),
  },
];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A project in two steps: what the user did in the field, then the groups. The same
 * steps change what an open project compares. */
export default defineComponent({
  components: { Board },
  setup() {
    const { t, locale } = useI18n(),
      p = useProjects(),
      words = useArrangeWords(),
      save = useBoardSave(words),
      { quotedList } = useProjectFormat();
    const opened = computed(
      () =>
        editor.value?.mode === 'create' ||
        (editor.value?.mode === 'compare' && !!current.value)
    );
    /** The comparison of the open project, not a new project. */
    const live = ref(false);
    trackOpenEditor(() => opened.value);
    const step = ref<1 | 2>(1);
    const saving = ref(false);
    const name = ref('');
    const heading = ref<HTMLElement>();
    const { a, canUndo, start, change, undo } = useBoard(
      words,
      () => (touched = true)
    );
    let touched = false;
    /** Groups already made for the other situations: going back loses nothing. */
    const made = new Map<string, Arrangement>();
    let criterion: string | null = null;
    let before = a.value;

    const { candidates, loading, load, forget } = useCandidates(
      () => projectService.candidates(),
      p.report
    );
    async function go(to: 1 | 2) {
      if (step.value === 2) made.set(criterion ?? a.value.kind, a.value);
      step.value = to;
      await nextTick();
      heading.value?.focus();
    }
    watch(editor, async (request) => {
      if (!request || !opened.value) return;
      live.value = request.mode === 'compare';
      step.value = 1;
      name.value = '';
      touched = false;
      made.clear();
      dropped.value = [];
      forget();
      start(emptyArrangement('none', words));
      if (live.value) {
        if (request.kind) choose(request.kind);
        return;
      }
      await load();
      const preset = candidates.value.find((o) => o.id === request.preset);
      if (editor.value !== request || !preset) return;
      if (preset.parcours) p.report(new Error('PROJECT_PARCOURS'));
      // The chronicle from which the user asked for a project.
      else
        start(
          put(
            a.value,
            [preset.id],
            a.value.kind === 'none' ? a.value.boxes[0].id : ''
          )
        );
    });

    /** Comparisons deleted in this window, the last one first: they can come back. */
    const dropped = shallowRef<{ id: string; name: string; from: Project }[]>(
      []
    );
    const undoDrop = ref<{ $el: HTMLElement }>();
    async function drop(c: ProjectCriterion) {
      const request = editor.value;
      const groups = quotedList(
        c.values.map((v) => v.name),
        4
      );
      const shownNow = c.id === current.value?.groupBy;
      const message =
        t('compare.dropCompareLost', { groups }) +
        (shownNow ? ' ' + t('compare.dropCompareNow') : '');
      const sure = await confirmDialog({
        title: t('compare.dropCompareTitle', { name: c.name }),
        message,
        cancel: {
          label: t('compare.dropCompareNo'),
          noCaps: true,
          flat: true,
        },
        ok: {
          label: t('compare.dropCompareOk'),
          color: 'negative',
          noCaps: true,
        },
      });
      if (!sure || editor.value !== request || saving.value) return;
      saving.value = true;
      try {
        let from: Project | undefined;
        const done = await p.save((latest: Project) => {
          from = latest;
          return withoutComparison(latest, c.id);
        });
        if (!done || !from || editor.value !== request) return;
        made.delete(c.id);
        dropped.value = [{ id: c.id, name: c.name, from }, ...dropped.value];
      } finally {
        saving.value = false;
      }
      await nextTick();
      undoDrop.value?.$el.focus();
    }
    async function restore() {
      const [last, ...others] = dropped.value;
      if (!last || saving.value) return;
      saving.value = true;
      try {
        if (
          await p.save((latest: Project) =>
            comparisonBack(latest, last.from, last.id)
          )
        )
          dropped.value = others;
      } finally {
        saving.value = false;
      }
      await nextTick();
      heading.value?.focus();
    }

    function choose(kind: ProjectKind, id: string | null = null) {
      dropped.value = [];
      criterion = id;
      const saved = live.value ? current.value : undefined;
      const known = made.get(id ?? kind);
      const base =
        known ??
        (saved
          ? arrangementOf(saved, kind, words, id ?? kind)
          : emptyArrangement(kind, words));
      // The project as it is now, or the chronicles added before another choice.
      start(saved && !made.size ? base : withMembers(base, a.value));
      before = saved ? arrangementOf(saved, kind, words, id ?? kind) : base;
      void go(2);
    }
    async function leaveTo(work: () => Promise<boolean>) {
      if (saving.value) return;
      saving.value = true;
      try {
        if (await work()) editor.value = undefined;
      } catch (e) {
        p.report(e);
      } finally {
        saving.value = false;
      }
    }
    /** A comparison already prepared: show it, or finish its groups. */
    function reopen(id: string) {
      const saved = current.value;
      if (!saved) return;
      const kind = projectKind({ ...saved, groupBy: id });
      if (arrangementProblem(arrangementOf(saved, kind, words, id)))
        return choose(kind, id);
      void leaveTo(async () => {
        if (id !== saved.groupBy && !(await p.save({ groupBy: id })))
          return false;
        await p.goTo('compare');
        return true;
      });
    }
    const submit = () =>
      leaveTo(async () => {
        if (live.value) {
          if (!(await save(a.value, before, criterion)).saved) return false;
          await p.goTo('compare');
          return true;
        }
        if (!(await p.leave())) return false;
        // Everything in one request: a failure leaves no half-made project.
        const edit = arrangementEdit(a.value, words);
        // The graphs start in the order of the list the user chose from, by name.
        const names = new Map(candidates.value.map((o) => [o.id, o.name]));
        const named = (edit.add ?? [])
          .map((id) => ({ id, name: names.get(id) ?? '' }))
          .sort((x, y) =>
            x.name.localeCompare(y.name, locale.value, { numeric: true })
          );
        const { id } = await projectService.create({
          ...edit,
          order: wholeOrder(
            (edit.assignments ?? []).map((x) => ({
              observationId: x.observationId,
              secondOf: x.secondOf ?? null,
            })),
            named.map((o) => o.id)
          ),
          name: name.value.trim(),
        });
        // The project exists from here: a second click must not create another one.
        editor.value = undefined;
        await p.refresh();
        await p.open(id, 'project_compare');
        return true;
      });
    async function close() {
      if (saving.value) return;
      const request = editor.value;
      if (
        (touched || name.value.trim()) &&
        !(await confirmDialog({
          title: t('compare.leaveTitle'),
          message: t(live.value ? 'compare.leaveChange' : 'compare.leaveDraft'),
          cancel: { label: t('compare.leaveStay'), noCaps: true, flat: true },
          ok: { label: t('compare.leaveOk'), color: 'negative', noCaps: true },
        }))
      )
        return;
      if (editor.value === request) editor.value = undefined;
    }

    const all = computed(() => [
      ...new Map(
        [
          ...candidates.value,
          ...((live.value && snapshot.value?.chronicles) || []),
        ].map((o) => [o.id, o])
      ).values(),
    ]);
    return {
      opened,
      live,
      step,
      saving,
      name,
      heading,
      a,
      canUndo,
      change,
      undo,
      load,
      loading,
      all,
      go,
      choose,
      reopen,
      submit,
      close,
      drop,
      dropped,
      restore,
      undoDrop,
      project: current,
      compact: compactWorkspace,
      ICONS,
      parts: PARTS,
      order: computed(() => current.value?.members.map((m) => m.observationId)),
      shown: computed(() =>
        live.value && current.value && !current.value.groupBy
          ? projectKind(current.value)
          : undefined
      ),
      prepared: computed(() =>
        (current.value?.criteria ?? []).map((c) => ({
          ...c,
          groups: c.values.map((v) => v.name).join(', '),
        }))
      ),
      title: computed(() =>
        step.value === 1
          ? 'ask'
          : a.value.kind === 'other'
          ? 'arrange'
          : 'sort' + capital(a.value.kind)
      ),
      lead: computed(() => {
        const { kind } = a.value;
        return kind === 'duo' || kind === 'none'
          ? 'how' + capital(kind)
          : 'howHand';
      }),
      pairs: computed(() =>
        samePeriodPairs(
          all.value.filter((o) => a.value.place[o.id] !== undefined)
        )
      ),
      blocked: computed(() => {
        const n = Object.keys(a.value.place).length;
        if (n > MAX_CHRONICLES) return t('compare.tooMany', { n });
        const problem =
          arrangementProblem(a.value) ??
          (live.value || name.value.trim() ? null : 'missingName');
        return problem ? t('compare.' + problem) : '';
      }),
    };
  },
});
</script>
<style lang="scss" scoped>
.wizard {
  width: min(620px, 96vw);
  max-width: none !important;
  max-height: 92vh;
  background: var(--surface);
  color: var(--text-strong);
  p {
    margin: 0 0 12px;
  }
}
.wizard--wide {
  width: min(1100px, 96vw);
  min-height: min(520px, 92vh);
}
.q-dialog__inner--maximized > .wizard {
  width: 100%;
  height: 100%;
  max-height: 100%;
}
.wizard__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 12px 10px 20px;
  h2 {
    margin: 0;
    font-size: 1.375rem;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: normal;
    outline: none;
  }
}
.wizard__step {
  font-size: 0.8125rem;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}
.wizard__body {
  min-height: 0;
  padding: 6px 20px 16px;
}
.wizard__name {
  max-width: 460px;
  margin: 4px 0 14px;
}
.wizard__prepared h3,
.wizard__part h3 {
  margin: 4px 0 8px;
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: normal;
}
.wizard__prepared + .wizard__part,
.wizard__part + .wizard__part {
  margin-top: 18px;
}
.prepared {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 10px;
  .choice {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
}
.prepared__drop {
  flex: none;
  width: 44px;
  height: 44px;
  color: var(--text-muted);
}
.wizard__dropped {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  overflow-wrap: anywhere;
  .q-btn {
    min-height: 40px;
  }
}
.choice {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 72px;
  margin-bottom: 10px;
  padding: 12px 12px 12px 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  font: inherit;
  color: var(--text-strong);
  text-align: left;
  cursor: pointer;
  &:hover {
    background: var(--tint);
  }
  &:focus-visible {
    outline: 2px solid var(--accent-text);
  }
  > .q-icon {
    flex: none;
    color: var(--text-muted);
  }
  > .choice__icon {
    color: var(--accent-text);
  }
}
.choice__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  overflow-wrap: anywhere;
  b {
    font-size: 1.0625rem;
    font-weight: 600;
  }
  span {
    font-size: 0.875rem;
    color: var(--text-muted);
  }
}
.choice__text > .choice__now {
  font-weight: 600;
  color: var(--accent-text);
}
// The six situations are seen at a glance, without scrolling.
.wizard--ask {
  width: min(760px, 96vw);
  .wizard__part {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    h3 {
      grid-column: 1 / -1;
      margin: 4px 0 0;
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--text-muted);
    }
    .choice {
      min-height: 64px;
      margin: 0;
      padding: 10px 14px;
    }
    // Alone in its part: over the whole width.
    .choice:only-of-type {
      grid-column: 1 / -1;
    }
  }
  .choice__text b {
    font-size: 1rem;
  }
  .choice__text span {
    font-size: 0.8125rem;
  }
}
.wizard .wizard__later {
  margin: 14px 0 0;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.wizard__foot {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  span {
    font-size: 0.875rem;
    color: var(--text-muted);
    text-align: right;
  }
}
.wizard__go {
  min-height: 44px;
  padding: 0 20px;
  font-weight: 600;
}
@media (max-width: 599px) {
  .wizard__head {
    padding: 10px 6px 6px 14px;
    h2 {
      font-size: 1.1875rem;
    }
  }
  .wizard__body {
    padding: 4px 14px 14px;
  }
  .wizard--ask .wizard__part {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .wizard__foot {
    flex-wrap: wrap;
    gap: 8px;
    padding-right: 14px;
    padding-left: 14px;
    span {
      flex: 1 0 100%;
      text-align: left;
      &:empty {
        display: none;
      }
    }
    .wizard__go {
      width: 100%;
    }
  }
}
</style>
