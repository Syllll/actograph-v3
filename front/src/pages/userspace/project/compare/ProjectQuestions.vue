<template>
  <div v-if="asked || done" class="questions">
    <div v-if="asked" class="questions__head">
      <button
        type="button"
        class="questions__bar"
        :class="{ 'questions__bar--quiet': !questions.length }"
        :aria-expanded="open"
        @click="toggle"
      >
        <q-icon name="mdi-help-circle-outline" size="20px" />
        <span class="col">{{
          $t('compare.toSettle', { n: total }, total)
        }}</span>
        <q-icon
          :name="open ? 'mdi-chevron-up' : 'mdi-chevron-down'"
          size="20px"
        />
      </button>
      <q-btn
        flat
        dense
        icon="mdi-close"
        size="11px"
        class="questions__hide"
        :aria-label="$t('compare.hideQuestions')"
        @click="hidden.add(project.id)"
        ><q-tooltip>{{ $t('compare.hideQuestions') }}</q-tooltip></q-btn
      >
    </div>
    <!-- One at a time, never answered in place of the user. -->
    <section v-if="asked && open && question" class="questions__one">
      <same-time-question
        v-if="question.same"
        :key="question.id"
        class="questions__same"
        :ids="question.same.ids"
        :readings="question.same.readings"
      />
      <template v-else-if="question.unset">
        <p>
          {{
            $t(
              'compare.bandUnsorted',
              { names: names(question.unset) },
              question.unset.length
            )
          }}
        </p>
        <q-btn
          unelevated
          no-caps
          class="bg-accent-strong text-white"
          :label="$t('compare.toGroups')"
          @click="p.goTo('groups')"
        />
      </template>
      <template v-else-if="question.name">
        <p>{{ textOf(question.name) }}</p>
        <q-btn
          outline
          no-caps
          :label="$t('compare.wordYes')"
          :disable="busy"
          @click="answer(question.name, true)"
        />
        <q-btn
          outline
          no-caps
          :label="$t('compare.wordNo')"
          :disable="busy"
          @click="answer(question.name, false)"
        />
      </template>
      <q-btn
        flat
        no-caps
        :label="$t('compare.wordLater')"
        @click="later.add(question.id)"
      />
    </section>
    <p v-if="done" class="questions__done" role="status">
      <q-icon name="mdi-check" size="18px" />
      <span class="col">{{ done.text }}</span>
      <q-btn
        flat
        dense
        no-caps
        class="q-px-sm"
        :label="$t('compare.undo')"
        :disable="busy"
        @click="undo"
      />
    </p>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, reactive, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  projectDuplicateGroups,
  projectKind,
  projectNameQuestions,
  type ProjectNameQuestion,
} from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import {
  nodeTitle,
  project,
  snapshot,
  view,
} from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import SameTimeQuestion from '../SameTimeQuestion.vue';

/** Until the application is closed: questions put off, and projects without questions. */
const later = reactive(new Set<string>());
const hidden = reactive(new Set<number>());

/** What only the user knows about the chronicles. Everything is counted meanwhile. */
export default defineComponent({
  components: { SameTimeQuestion },
  props: { nameOf: { type: Function, required: true } },
  setup(props) {
    const { t } = useI18n(),
      p = useProjects(),
      { quotedList } = useProjectFormat();
    const names = (ids: number[]) =>
      quotedList(ids.map((id) => props.nameOf(id)));
    const all = computed(() => {
      const unset = view.value.unset.map((r) => r.observationId);
      return [
        ...projectDuplicateGroups(snapshot.value?.duplicates ?? []).map(
          (same) => ({
            id: 'same|' + same.ids.join(),
            same,
            unset: undefined,
            name: undefined,
          })
        ),
        // Without two groups, the page already says to make them.
        ...(unset.length && view.value.groups.length > 1
          ? [
              {
                id: 'unset|' + unset.join(),
                unset,
                same: undefined,
                name: undefined,
              },
            ]
          : []),
        ...projectNameQuestions(view.value).map((name) => ({
          id: 'name|' + name.id,
          name,
          same: undefined,
          unset: undefined,
        })),
      ];
    });
    const questions = computed(() => all.value.filter((q) => !later.has(q.id)));
    const deferred = computed(() => all.value.length - questions.value.length);
    const open = ref(false);
    const done = shallowRef<{ text: string; keys: string[] }>();
    async function answer(q: ProjectNameQuestion, yes: boolean) {
      const keys: string[] = [];
      for (const n of q.nodes) {
        if (
          !(await p.save({
            link: { from: n.key, to: yes ? q.target.key : 'apart' },
          }))
        )
          break;
        keys.push(n.key);
      }
      const codes = quotedList(
        q.nodes.filter((n) => keys.includes(n.key)).map((n) => n.name)
      );
      if (keys.length)
        done.value = {
          keys,
          text: t(
            yes ? 'compare.wordDone' : 'compare.wordKept',
            { codes, target: q.target.name },
            keys.length
          ),
        };
    }
    async function undo() {
      for (const from of done.value?.keys ?? [])
        if (!(await p.save({ link: { from, to: null } }))) return;
      done.value = undefined;
    }
    return {
      p,
      busy: p.busy,
      names,
      questions,
      question: computed(() => questions.value[0]),
      deferred,
      total: computed(() => questions.value.length || deferred.value),
      later,
      hidden,
      project,
      asked: computed(
        () => all.value.length > 0 && !hidden.has(project.value.id)
      ),
      open,
      done,
      answer,
      undo,
      toggle() {
        // Put off earlier: asked again only when the user comes back to them.
        if (!questions.value.length) {
          for (const q of all.value) later.delete(q.id);
          open.value = true;
        } else open.value = !open.value;
      },
      textOf(q: ProjectNameQuestion) {
        const n = q.observationIds.length;
        const params = {
          where:
            n > 1 ? names(q.observationIds) : props.nameOf(q.observationIds[0]),
          target: q.target.name,
          code: nodeTitle(q.nodes[0]),
          codes: quotedList(q.nodes.map((x) => x.name)),
        };
        const split =
          projectKind(project.value) === 'none' ? 'wordSplitNone' : 'wordSplit';
        return t('compare.' + (q.split ? split : 'wordOne'), params, n);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.questions {
  margin-bottom: 14px;
  font-size: 0.875rem;
  p {
    margin: 0 0 10px;
  }
}
.questions__head {
  position: relative;
}
.questions__hide {
  position: absolute;
  top: 1px;
  right: 1px;
  bottom: 1px;
  width: 40px;
  color: var(--notice-text);
}
.questions__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 42px;
  padding: 4px 46px 4px 12px;
  border: 1px solid var(--notice-line);
  border-radius: 10px;
  background: var(--notice-bg);
  color: var(--notice-text);
  font: inherit;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  &--quiet {
    border-color: transparent;
    background: none;
    color: var(--text-muted);
    font-weight: 400;
  }
  &[aria-expanded='true'] {
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
  }
}
.questions__one {
  padding: 12px;
  border: 1px solid var(--notice-line);
  border-top: 0;
  border-radius: 0 0 10px 10px;
  > .q-btn {
    min-height: 40px;
    margin: 0 6px 6px 0;
  }
  // The box already has its own border.
  .questions__same {
    padding-top: 0;
    border-top: 0;
  }
}
.questions .questions__done {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  color: var(--text-muted);
}
</style>
