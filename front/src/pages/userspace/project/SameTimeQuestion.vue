<template>
  <section class="same-time" :aria-label="nameList(ids)">
    <ul>
      <li v-for="o in rows" :key="o.observationId" class="same-time__row">
        <span class="col">
          <button type="button" class="same-time__name" @click="p.openChronicle(o.observationId)">
            {{ o.source.name }}
          </button>
          <span class="same-time__note same-time__when">{{ date(o.source) }}, {{ fd(o.duration, false) }}</span>
        </span>
      </li>
    </ul>
    <p class="same-time__note">
      {{ $t('projects.readings_' + readings) }}
      <template v-if="left">{{ $t('projects.stillToSay', { pairs: left }) }}</template>
    </p>
    <p>
      <b>{{ $t('projects.sameTimeTitle') }}</b>
      <template v-if="ids.length === 2">{{ ' ' + $t('compare.sameTimeWait') }}</template>
    </p>
    <div role="radiogroup" :aria-label="$t('projects.sameTimeTitle')">
      <template v-for="key in answers" :key="key">
        <label class="same-time__answer">
          <q-radio v-model="answer" dense color="accent" :val="key" :aria-label="$t('projects.answer_' + key)" />
          <span>
            {{ $t('projects.answer_' + key) }}
            <span class="same-time__note same-time__hint">{{ $t('projects.answerHint_' + key) }}</span>
          </span>
        </label>
        <div
          v-if="key === answer && key !== 'copy' && ids.length > 2"
          class="same-time__detail"
          role="group"
          :aria-label="$t('projects.whichOnes')"
        >
          {{ $t('projects.whichOnes') }}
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
          v-if="key === answer && key === 'session' && kept.length > 1"
          class="same-time__detail"
          role="radiogroup"
          :aria-label="$t('projects.whichReference')"
        >
          {{ $t('projects.whichReference') }}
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
        <div v-if="key === answer && key === 'copy'" class="same-time__detail">
          <q-btn
            v-for="o in rows"
            :key="o.observationId"
            outline
            dense
            no-caps
            align="left"
            color="accent"
            class="q-px-sm"
            :label="$t('projects.dupRemove', { name: o.source.name })"
            :disable="p.busy.value"
            @click="remove(o)"
          />
        </div>
      </template>
    </div>
    <div v-if="answer && answer !== 'copy'" class="same-time__send">
      <q-btn
        unelevated
        no-caps
        class="bg-accent-strong text-white q-px-md"
        :label="$t('projects.save')"
        :disable="p.busy.value || !!why"
        :aria-describedby="'same-time-why-' + ids[0]"
        @click="submit"
      />
      <span :id="'same-time-why-' + ids[0]" class="same-time__note" role="status">{{ why }}</span>
    </div>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectDuplicateGroup, ProjectRow } from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import { notice, snapshot, view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';

const answers = ['session', 'separate', 'copy'] as const;
export default defineComponent({
  props: {
    ids: { type: Array as PropType<number[]>, required: true },
    readings: { type: String as PropType<ProjectDuplicateGroup['readings']>, required: true },
  },
  setup(props) {
    const { t } = useI18n(),
      p = useProjects(),
      format = useProjectFormat();
    const rows = computed(() => view.value.rows.filter((o) => props.ids.includes(o.observationId)));
    // Only some of the pairs: name them, so that the question is clear.
    const left = computed(() => {
      const pairs = (snapshot.value?.duplicates ?? []).filter((d) => props.ids.includes(d.sourceId));
      const n = props.ids.length;
      return pairs.length < (n * (n - 1)) / 2 && pairs.length < 6
        ? pairs.map((d) => format.nameList([d.sourceId, d.mergedId])).join(' ; ')
        : '';
    });
    const kept = computed(() => rows.value.filter((o) => chosen.value.includes(o.observationId)));
    const answer = ref<(typeof answers)[number]>();
    // Two chronicles: the answer is about both. More: the user says which ones.
    const all = () => (props.ids.length > 2 ? [] : [...props.ids]);
    const chosen = ref(all());
    // Never chosen in place of the user.
    const reference = ref<number>();
    watch(chosen, (ids) => {
      if (reference.value && !ids.includes(reference.value)) reference.value = undefined;
    });
    const why = computed(() => {
      if (chosen.value.length < 2) return t('projects.whyChosen');
      return answer.value === 'session' && !reference.value ? t('projects.whyReference') : '';
    });
    async function submit() {
      if (why.value) return;
      const others = chosen.value.filter((id) => id !== reference.value);
      const session = answer.value === 'session';
      const kept = reference.value;
      if (session && !kept) return;
      const name = (kept && format.name(kept)) || '';
      if (
        await p.save(session && kept ? { session: { reference: kept, others } } : { separate: chosen.value })
      ) {
        // With three chronicles or more, there may be another answer to give.
        answer.value = undefined;
        reference.value = undefined;
        chosen.value = all();
        notice(t(session ? 'projects.sessionSaved' : 'projects.separateSaved', { name }));
      }
    }
    async function remove(o: ProjectRow) {
      if (await p.save({ remove: [o.observationId] }))
        notice(t('projects.detached', { name: o.source.name }));
    }
    return { ...format, p, rows, left, kept, answer, answers, chosen, reference, why, submit, remove };
  },
});
</script>
<style lang="scss" scoped>
.same-time {
  border-top: 1px solid var(--line);
  padding: 8px 0 14px;
  p {
    margin: 0 0 8px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
}
.same-time__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  overflow-wrap: anywhere;
  > .col {
    min-width: 160px;
  }
}
.same-time__name {
  border: 0;
  background: none;
  padding: 6px 8px 0 0;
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
.same-time__detail {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 2px 0 10px 28px;
  overflow-wrap: anywhere;
}
.same-time__send {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin-top: 8px;
  .q-btn {
    min-height: 40px;
  }
}
.same-time__hint,
.same-time__when {
  display: block;
}
.same-time__when {
  padding-bottom: 6px;
}
</style>
