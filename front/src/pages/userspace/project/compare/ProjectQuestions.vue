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
          $t('compare.toSettle', { n: announced }, announced)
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
    <section v-if="showing" class="questions__one">
      <answer-done
        v-if="done"
        class="q-mb-sm"
        :text="done.text"
        :busy="busy"
        @undo="undo"
      />
      <p v-if="total > 1" class="questions__step">
        {{ $t('projects.questionOf', { n: step, total }) }}
      </p>
      <same-time-question
        v-if="question.same"
        :key="question.id"
        :ids="question.same.ids"
        :answered="say"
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
      <match-question
        v-else-if="question.match"
        :key="question.id"
        :match="question.match"
        :answered="matched"
      />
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
    <answer-done
      v-if="done && !showing"
      class="q-mt-sm"
      :text="done.text"
      :busy="busy"
      @undo="undo"
    />
  </div>
</template>
<script lang="ts">
import {
  computed,
  defineComponent,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import {
  projectDuplicateGroups,
  projectKind,
  projectNameQuestions,
  type ProjectNameQuestion,
} from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import {
  current,
  nodeTitle,
  project,
  snapshot,
  view,
} from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import AnswerDone from '../AnswerDone.vue';
import MatchQuestion from '../MatchQuestion.vue';
import SameTimeQuestion, { type SameTimeDone } from '../SameTimeQuestion.vue';
import { useMatches, type MatchAnswer } from '../use-matches';

/** Until the application is closed: questions put off, and projects without questions. */
const later = reactive(new Set<string>());
const hidden = reactive(new Set<number>());

/** What only the user knows about the chronicles. Everything is counted meanwhile. */
export default defineComponent({
  components: { AnswerDone, MatchQuestion, SameTimeQuestion },
  props: { nameOf: { type: Function, required: true } },
  setup(props) {
    const { t } = useI18n(),
      p = useProjects(),
      matches = useMatches(),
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
            match: undefined,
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
                match: undefined,
                name: undefined,
              },
            ]
          : []),
        ...view.value.protocol.matches.map((match) => ({
          id: 'match|' + match.id,
          match,
          same: undefined,
          unset: undefined,
          name: undefined,
        })),
        ...projectNameQuestions(view.value).map((name) => ({
          id: 'name|' + name.id,
          name,
          same: undefined,
          unset: undefined,
          match: undefined,
        })),
      ];
    });
    const questions = computed(() => all.value.filter((q) => !later.has(q.id)));
    const deferred = computed(() => all.value.length - questions.value.length);
    const open = ref(false);
    const question = computed(() => questions.value[0]);
    const asked = computed(
      () => all.value.length > 0 && !hidden.has(project.value.id)
    );
    /** Answered since the page was opened, to number the questions. */
    const answered = ref(0);
    const total = computed(() => answered.value + all.value.length);
    const last = shallowRef<{
      text: string;
      settled: boolean;
      revision?: string;
      undo: () => Promise<boolean>;
    }>();
    // Another change since then: taking the answer back could undo it too.
    const done = computed(() =>
      last.value?.revision === current.value?.revision ? last.value : undefined
    );
    watch(
      () => current.value?.id,
      () => {
        answered.value = 0;
        last.value = undefined;
      }
    );
    function say({ text, settled, revision, undo }: SameTimeDone) {
      last.value = { text, settled, revision, undo: () => p.save(undo) };
      if (settled) answered.value++;
    }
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
      if (keys.length) {
        const settled = keys.length === q.nodes.length;
        if (settled) answered.value++;
        last.value = {
          settled,
          revision: current.value?.revision,
          async undo() {
            for (const from of keys)
              if (!(await p.save({ link: { from, to: null } }))) return false;
            return true;
          },
          text: t(
            yes ? 'compare.wordDone' : 'compare.wordKept',
            { codes, target: q.target.name },
            keys.length
          ),
        };
      }
    }
    /** Categories or observables of the same name, or nearly. */
    function matched({ text, settled, done: nodes }: MatchAnswer) {
      last.value = {
        text,
        settled,
        revision: current.value?.revision,
        undo: () => matches.undo(nodes),
      };
      if (settled) answered.value++;
    }
    async function undo() {
      const taken = done.value;
      if (!taken || !(await taken.undo())) return;
      last.value = undefined;
      if (taken.settled) answered.value--;
    }
    return {
      p,
      busy: p.busy,
      names,
      questions,
      question,
      total,
      /** Those put off come before the one shown. */
      step: computed(() => answered.value + deferred.value + 1),
      /** Folded, only what is left to answer. */
      announced: computed(() =>
        open.value && questions.value.length
          ? total.value
          : questions.value.length || deferred.value
      ),
      showing: computed(() => asked.value && open.value && !!question.value),
      later,
      hidden,
      project,
      asked,
      open,
      done,
      say,
      matched,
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
}
.questions .questions__step {
  margin-bottom: 8px;
  font-weight: 600;
  color: var(--accent-text);
}
</style>
