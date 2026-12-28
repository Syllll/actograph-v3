<template>
  <q-dialog :model-value="true" class="actograph-dialog" @hide="$emit('close')">
    <DDialogCard
      class="helping"
      :title="title"
      size="md"
      :cancel-label="$t('compare.cancel')"
    >
      <q-spinner v-if="loading" size="md" :aria-label="$t('compare.loading')" />
      <div v-else-if="step === 'how'" class="help">
        <q-btn
          v-for="m in methods"
          :key="m.id"
          outline
          no-caps
          align="left"
          color="accent"
          class="help__way"
          :icon="m.icon"
          :label="$t('compare.' + m.id)"
          @click="choose(m.id)"
        />
      </div>

      <template v-else-if="step === 'which'">
        <p v-if="way === 'helpHour'" class="help__hint">
          {{ $t('compare.helpHourHint') }}
        </p>
        <chronicle-picker
          v-model="ids"
          :items="items"
          :a="a"
          :parts="started"
        />
      </template>

      <template v-else-if="step === 'ask'">
        <template v-if="way === 'helpDate'">
          <input
            v-model="date"
            type="date"
            class="help__date"
            :aria-label="title"
          />
          <p class="help__hint">{{ $t('compare.helpDateHint') }}</p>
        </template>
        <div v-else role="radiogroup" :aria-label="title">
          <label v-for="c in columns" :key="c.index" class="help__part">
            <q-radio
              v-model="part"
              :val="c.index"
              color="accent"
              :aria-label="c.text"
            />
            <span
              >{{ c.text
              }}<span v-if="c.missing" class="help__hint">{{
                $t('compare.helpGap', { n: c.missing }, c.missing)
              }}</span></span
            >
          </label>
        </div>
      </template>

      <template v-else>
        <p v-if="scattered" role="status">
          {{
            $t('compare.helpScattered', {
              boxes: proposal.boxes.length,
              n: ids.length,
            })
          }}
        </p>
        <div v-else class="help">
          <div role="status" class="help">
            <p>{{ $t('compare.helpPreview') }}</p>
            <p v-if="started">{{ $t('compare.helpOnly') }}</p>
            <p v-else class="help__warn">
              {{ $t('compare.helpAdded', ids.length) }}
            </p>
          </div>
          <details
            v-for="b in next.boxes"
            :key="b.id"
            class="help__box"
            :open="next.boxes.length <= many"
          >
            <summary>
              <b>{{ b.name }}</b>
              <span>{{ countText(next, b.id) }}</span>
            </summary>
            <ul>
              <li v-for="o in inside(b.id)" :key="o.id">
                {{ o.name }} <span>{{ when(o) }}</span>
              </li>
            </ul>
          </details>
          <p v-if="left">{{ $t('compare.helpLeft', { n: left }, left) }}</p>
        </div>
      </template>

      <template #actions>
        <DCancelBtn
          v-if="step !== 'how'"
          :label="$t('compare.back')"
          @click="step = before"
        />
        <DCancelBtn
          :label="
            $t(
              step === 'preview' && !scattered
                ? 'compare.helpRefuse'
                : 'compare.cancel'
            )
          "
          @click="$emit('close')"
        />
        <DSubmitBtn
          v-if="step !== 'how' && !(step === 'preview' && scattered)"
          :label="
            $t(step === 'preview' ? 'compare.helpAccept' : 'compare.helpNext')
          "
          :disable="!ready"
          @click="forward"
        />
      </template>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  arrangeByDate,
  arrangeByHour,
  arrangeByName,
  arrangeByWeekday,
  projectNameColumns,
  scatteredProposal,
  type Arrangement,
  type ProjectCandidate,
} from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import DCancelBtn from '@lib-improba/components/app/buttons/DCancelBtn.vue';
import DSubmitBtn from '@lib-improba/components/app/buttons/DSubmitBtn.vue';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { SIDE_BY_SIDE, inBox, withProposal } from './board';
import { useArrangeWords, useCountText, useWhen } from './use-board';
import ChroniclePicker from './ChroniclePicker.vue';

const WAYS = [
  { id: 'helpName', icon: 'mdi-format-text' },
  { id: 'helpHour', icon: 'mdi-clock-outline' },
  { id: 'helpDay', icon: 'mdi-calendar-week' },
  { id: 'helpDate', icon: 'mdi-calendar-arrow-right' },
] as const;
type Way = (typeof WAYS)[number]['id'];
/** Groups made only because the user asks for them. The user says which chronicles and
 * how, sees the result, then accepts or refuses it. */
export default defineComponent({
  components: { DDialogCard, DCancelBtn, DSubmitBtn, ChroniclePicker },
  props: {
    a: { type: Object as PropType<Arrangement>, required: true },
    /** Chronicles to choose from. */
    items: { type: Array as PropType<ProjectCandidate[]>, required: true },
    /** Every chronicle that can be named in the result. */
    all: { type: Array as PropType<ProjectCandidate[]>, required: true },
    loading: Boolean,
  },
  emits: ['accept', 'close'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      words = useArrangeWords(),
      { quotedList } = useProjectFormat();
    const step = ref<'how' | 'which' | 'ask' | 'preview'>('how');
    const way = ref<Way>('helpName');
    const ids = ref<number[]>([]);
    const part = ref<number>();
    const date = ref('');
    const chosen = computed(() =>
      props.items.filter((o) => ids.value.includes(o.id))
    );
    const asks = computed(
      () => way.value === 'helpName' || way.value === 'helpDate'
    );
    const proposal = computed(() => {
      if (way.value === 'helpHour') return arrangeByHour(chosen.value, words);
      if (way.value === 'helpDay') return arrangeByWeekday(chosen.value, words);
      if (way.value === 'helpDate')
        return arrangeByDate(chosen.value, date.value, words);
      return arrangeByName(chosen.value, part.value ?? 0, words);
    });
    const next = computed(() => withProposal(props.a, proposal.value, words));
    const known = computed(() => new Map(props.all.map((o) => [o.id, o])));
    const started = computed(() => Object.keys(props.a.place).length > 0);
    /** Groups made one chronicle at a time are of no use, unless they exist already. */
    const scattered = computed(
      () =>
        scatteredProposal(proposal.value) &&
        next.value.boxes.some((b) => !props.a.boxes.some((x) => x.id === b.id))
    );
    return {
      step,
      way,
      ids,
      part,
      date,
      next,
      when: useWhen(),
      many: SIDE_BY_SIDE,
      methods: computed(() =>
        WAYS.filter((m) => m.id !== 'helpDate' || props.a.kind === 'avant')
      ),
      title: computed(() => {
        if (step.value === 'which') return t('compare.helpWhich');
        if (step.value === 'ask')
          return t(
            way.value === 'helpDate'
              ? 'compare.helpDateAsk'
              : 'compare.helpPart'
          );
        return t(
          step.value === 'how' ? 'compare.helpTitle' : 'compare.' + way.value
        );
      }),
      columns: computed(() =>
        projectNameColumns(chosen.value).map((c) => ({
          ...c,
          text: quotedList(c.values, 4),
        }))
      ),
      proposal,
      scattered,
      started,
      countText: useCountText(),
      left: computed(
        () =>
          inBox(next.value, '').filter((id) => !next.value.second[id]).length
      ),
      inside: (box: string) =>
        inBox(next.value, box).flatMap((id) => known.value.get(id) ?? []),
      before: computed(() => {
        if (step.value === 'preview') return asks.value ? 'ask' : 'which';
        return step.value === 'ask' ? 'which' : 'how';
      }),
      ready: computed(() => {
        if (step.value === 'which') return ids.value.length > 0;
        if (step.value !== 'ask') return true;
        return way.value === 'helpDate'
          ? !!date.value
          : part.value !== undefined;
      }),
      choose: (id: Way) => {
        way.value = id;
        step.value = 'which';
      },
      forward: () => {
        if (step.value === 'preview')
          emit('accept', next.value, t('compare.helpDone', ids.value.length));
        else if (step.value === 'which' && asks.value) {
          part.value = undefined;
          step.value = 'ask';
        } else step.value = 'preview';
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.helping {
  :deep(.q-btn) {
    min-height: 40px;
  }
  :deep(.text-uppercase) {
    text-transform: none !important;
  }
}
.help {
  display: flex;
  flex-direction: column;
  gap: 8px;
  p {
    margin: 0;
  }
}
.help__way {
  min-height: 48px;
}
.help__hint {
  display: block;
  margin: 0 0 10px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.help__date {
  min-height: 40px;
  margin-bottom: 10px;
  padding: 0 10px;
  border: 1px solid var(--control);
  border-radius: 6px;
  background: var(--surface);
  font: inherit;
  color: inherit;
  color-scheme: inherit;
}
.help__part {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 48px;
  overflow-wrap: anywhere;
  cursor: pointer;
  .help__hint {
    margin: 0;
  }
}
.help__box {
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow-wrap: anywhere;
  summary {
    display: list-item;
    padding: 10px 0;
    cursor: pointer;
  }
  span {
    margin-left: 6px;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  ul {
    margin: 0 0 10px;
    padding-left: 18px;
  }
}
.help__warn {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
}
</style>
