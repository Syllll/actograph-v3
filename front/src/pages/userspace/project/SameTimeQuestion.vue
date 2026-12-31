<template>
  <section class="same-time" :aria-label="nameList(ids)">
    <!-- What ActoGraph has noticed, copies together. -->
    <div
      v-for="b in blocks"
      :key="b.ids.join()"
      class="same-time__block"
      :class="{ 'same-time__block--same': b.ids.length > 1 }"
    >
      <ul>
        <li v-for="o in rowsOf(b.ids)" :key="o.observationId">
          <button type="button" class="same-time__name" @click="p.openChronicle(o.observationId)">
            {{ o.source.name }}
          </button>
          <span class="same-time__note">{{ date(o.source) }}, {{ fd(o.duration, false) }}</span>
        </li>
      </ul>
      <p v-if="b.ids.length > 1">{{ $t('projects.sameReadings', { n: b.ids.length }) }}</p>
      <p v-for="l in b.links" :key="l.kind">
        {{ $t('projects.readings_' + l.kind, { names: nameList(l.ids, l.ids.length > 2 ? 1 : 2) }, b.ids.length) }}
      </p>
    </div>
    <h3>{{ title }}</h3>
    <p class="same-time__note">
      {{ many ? $t('projects.sameTimeSteps') : $t('compare.sameTimeWait') }}
    </p>
    <div role="radiogroup" :aria-label="title">
      <template v-for="key in answers" :key="key">
        <label class="same-time__answer">
          <q-radio v-model="answer" dense color="accent" :val="key" :aria-label="labelOf(key)" />
          <span>
            {{ labelOf(key) }}
            <span class="same-time__note same-time__hint">{{ hintOf(key) }}</span>
          </span>
        </label>
        <div v-if="key === answer" class="same-time__detail">
          <div v-if="many || key === 'copy'" role="group" :aria-label="$t('projects.whichOnes_' + key)">
            <b>{{ $t('projects.whichOnes_' + key) }}</b>
            <q-checkbox
              v-for="o in rows"
              :key="o.observationId"
              v-model="chosen"
              dense
              color="accent"
              :val="o.observationId"
              :label="o.source.name"
            />
          </div>
          <div
            v-if="key === 'session' && kept.length > 1"
            role="radiogroup"
            :aria-label="$t('projects.whichReference')"
          >
            <b>{{ $t('projects.whichReference') }}</b>
            <q-radio
              v-for="o in kept"
              :key="o.observationId"
              v-model="reference"
              dense
              color="accent"
              :val="o.observationId"
              :label="o.source.name"
            />
          </div>
          <!-- What the button will do, before it is clicked. -->
          <div :id="'same-time-effect-' + ids[0]" class="same-time__effect" role="status">
            <template v-if="why">{{ why }}</template>
            <template v-else>
              <b>{{ $t('projects.effectTitle') }}</b>
              <ul>
                <li v-for="text in effect" :key="text">{{ text }}</li>
              </ul>
            </template>
          </div>
          <q-btn
            unelevated
            no-caps
            class="bg-accent-strong text-white q-px-md"
            :label="
              key === 'copy' && !why
                ? $t('projects.dupRemove', { n: chosen.length }, chosen.length)
                : $t('projects.saveAnswer_' + key)
            "
            :disable="p.busy.value || !!why"
            :aria-describedby="'same-time-effect-' + ids[0]"
            @click="submit"
          />
        </div>
      </template>
    </div>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectDuplicateGroups, projectRemovalLoss, type ProjectEdit } from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import { current, snapshot, view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import {
  SAME_TIME_ANSWERS,
  sameTimeBlocks,
  sameTimeLost,
  sameTimeRest,
  undoAnswer,
  type SameTimeAnswer,
} from './same-time';

export interface SameTimeDone {
  text: string;
  /** Nothing is left to ask about these chronicles. */
  settled: boolean;
  /** The project this answer produced: any other change makes the undo unsafe. */
  revision: string;
  undo: ProjectEdit;
}
/** Chronicles observed at the same time: only the user knows what they are. Nothing
 * changes before the button, which says what it does. */
export default defineComponent({
  props: {
    ids: { type: Array as PropType<number[]>, required: true },
    /** Not an event: once answered, this question is often no longer on the page. */
    answered: { type: Function as PropType<(done: SameTimeDone) => void>, required: true },
  },
  setup(props) {
    const { t } = useI18n(),
      p = useProjects(),
      format = useProjectFormat();
    const { nameList } = format;
    const rows = computed(() => view.value.rows.filter((o) => props.ids.includes(o.observationId)));
    const rowsOf = (ids: number[]) => rows.value.filter((o) => ids.includes(o.observationId));
    const pairs = () => snapshot.value?.duplicates ?? [];
    const many = computed(() => props.ids.length > 2);
    const blocks = computed(() =>
      sameTimeBlocks(
        rows.value.map((o) => o.observationId),
        pairs()
      )
    );
    const answer = ref<SameTimeAnswer>();
    // Never chosen in place of the user, unless the answer can only be about both.
    const chosen = ref<number[]>([]);
    const reference = ref<number>();
    watch(answer, (key) => {
      chosen.value = many.value || key === 'copy' ? [] : [...props.ids];
      reference.value = undefined;
    });
    watch(chosen, (ids) => {
      if (reference.value && !ids.includes(reference.value)) reference.value = undefined;
    });
    const kept = computed(() => rowsOf(chosen.value));
    const why = computed(() => {
      const n = chosen.value.length;
      if (answer.value === 'copy') {
        if (!n) return t('projects.whyCopy');
        return n === props.ids.length ? t('projects.whyAll') : '';
      }
      if (n < 2) return t('projects.whyChosen');
      return answer.value === 'session' && !reference.value ? t('projects.whyReference') : '';
    });
    const names = (ids: number[]) => nameList(ids, props.ids.length);
    const effect = computed(() => {
      const key = answer.value;
      if (!key || why.value) return [];
      const ids = rows.value.map((o) => o.observationId);
      const picked = ids.filter((id) => chosen.value.includes(id));
      const say = (name: string, list: number[]) =>
        list.length ? [t('projects.' + name, { names: names(list) }, list.length)] : [];
      const rest = sameTimeRest(ids, pairs(), key, picked, reference.value);
      const texts =
        key === 'copy'
          ? [
              ...say('effectOut', picked),
              ...say(
                'effectIn',
                ids.filter((id) => !picked.includes(id))
              ),
              ...say('effectLost', sameTimeLost(ids, pairs(), picked)),
              ...(picked.some((id) => projectRemovalLoss(view.value.protocol, id).names)
                ? [t('projects.effectNames')]
                : []),
            ]
          : key === 'separate'
          ? say('effectSeparate', picked)
          : [
              ...say('effectReference', reference.value ? [reference.value] : []),
              ...say(
                'effectSecond',
                picked.filter((id) => id !== reference.value)
              ),
            ];
      return [...texts, ...say('effectRest', rest), t('projects.effectUndo')];
    });
    async function submit() {
      const key = answer.value,
        before = current.value,
        lead = reference.value;
      if (!key || !before || why.value) return;
      const { ids, answered } = props;
      const picked = rows.value.map((o) => o.observationId).filter((id) => chosen.value.includes(id));
      const others = picked.filter((id) => id !== lead);
      // Read before the save: a removed chronicle has no name afterwards.
      const said = t(
        'projects.done_' + key,
        { names: names(key === 'session' ? others : picked), name: lead ? names([lead]) : '' },
        key === 'session' ? others.length : picked.length
      );
      const edit: ProjectEdit =
        key === 'copy'
          ? { remove: picked }
          : key === 'separate'
          ? { separate: picked }
          : { session: { reference: lead ?? 0, others } };
      if (!(await p.save(edit))) return;
      const after = current.value;
      if (!after || after.id !== before.id) return;
      const left = projectDuplicateGroups(pairs())
        .flatMap((g) => g.ids)
        .filter((id) => ids.includes(id));
      answer.value = undefined;
      answered({
        text: left.length ? said + ' ' + t('projects.stillToSay', { names: names(left) }) : said,
        settled: !left.length,
        revision: after.revision,
        undo: undoAnswer(before, after),
      });
    }
    return {
      ...format,
      p,
      rows,
      rowsOf,
      blocks,
      many,
      answer,
      answers: SAME_TIME_ANSWERS,
      title: computed(() => t(many.value ? 'projects.sameTimeMany' : 'projects.sameTimeTitle')),
      labelOf: (key: SameTimeAnswer) =>
        t('projects.answer_' + (key === 'copy' && many.value ? 'copies' : key)),
      hintOf: (key: SameTimeAnswer) =>
        t('projects.answerHint_' + (key === 'copy' && many.value ? 'copies' : key)),
      chosen,
      kept,
      reference,
      why,
      effect,
      submit,
    };
  },
});
</script>
<style lang="scss" scoped>
.same-time {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
  p {
    margin: 0 0 8px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  h3 {
    margin: 16px 0 4px;
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0;
  }
}
.same-time__block {
  margin-bottom: 10px;
  padding-left: 12px;
  border-left: 3px solid var(--line);
  &--same {
    border-left-color: var(--accent-text);
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 12px;
  }
  p {
    margin: 2px 0 0;
  }
}
.same-time__name {
  border: 0;
  background: none;
  padding: 5px 0;
  font: inherit;
  font-weight: 500;
  text-align: left;
  text-decoration: underline;
  color: var(--text-strong);
  cursor: pointer;
}
.same-time__note {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.same-time__answer {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 0;
  cursor: pointer;
}
.same-time__hint {
  display: block;
}
.same-time__detail {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 4px 0 14px 28px;
  > [role='group'],
  > [role='radiogroup'] {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  b {
    font-weight: 600;
  }
  > .q-btn {
    min-height: 40px;
  }
}
.same-time__effect {
  align-self: stretch;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
  li {
    margin-top: 2px;
  }
}
</style>
