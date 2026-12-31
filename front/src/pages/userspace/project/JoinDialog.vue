<template>
  <q-dialog
    :model-value="modelValue"
    class="actograph-dialog"
    :persistent="saving"
    :aria-label="$t('projects.joinTitle')"
    @before-show="read"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      class="join"
      size="md"
      :title="$t('projects.joinTitle')"
      :cancel-label="$t('dialogs.cancel')"
      :cancel-disable="saving"
      :submit-label="$t('projects.joinSubmit', { n: chosen.length }, chosen.length)"
      :submit-disable="!!why"
      :submit-loading="saving"
      @cancel="$emit('update:modelValue', false)"
      @submit="submit"
    >
      <template v-if="base">
        <p>{{ $t(possible ? 'projects.joinWith' : 'projects.joinNothing', { name: title(base) }) }}</p>
        <ul class="join__list">
          <li v-for="line in lines" :key="line.node.key">
            <q-checkbox
              :model-value="picked.includes(line.node.key)"
              color="accent"
              :disable="!!line.why"
              :label="title(line.node)"
              :aria-describedby="'join-' + line.node.key"
              @update:model-value="toggle(line.node.key)"
            />
            <div :id="'join-' + line.node.key" class="join__about">{{ line.why || line.about }}</div>
          </li>
        </ul>
        <fieldset v-if="names.length > 1" class="join__names">
          <legend>{{ $t('projects.joinName') }}</legend>
          <q-radio
            v-for="n in names"
            :key="n.key"
            :model-value="name"
            :val="n.key"
            color="accent"
            :label="n.name"
            @update:model-value="name = n.key"
          />
        </fieldset>
        <p v-if="possible" class="join__hint">{{ $t('projects.joinHint') }}</p>
        <p v-if="possible && why" class="join__hint" role="status">{{ why }}</p>
      </template>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectCategoryObstacle, projectName } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { view, nodeTitle } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { trackOpenEditor } from 'src/utils/open-editors';
import { useMatches, type MatchAnswer } from './use-matches';

/** Several categories counted as one. The impossible ones are listed with the reason. */
export default defineComponent({
  components: { DDialogCard },
  props: {
    modelValue: Boolean,
    category: { type: String, required: true },
    /** Categories the user has just said to be the same, this one included. */
    proposed: { type: Array as PropType<string[]>, default: () => [] },
    /** A function, not an event: the question that opened this window may be gone. */
    joined: { type: Function as PropType<(answer: MatchAnswer) => void>, required: true },
  },
  emits: { 'update:modelValue': (_open: boolean) => true },
  setup(props, { emit }) {
    const { t } = useI18n(),
      { nameList } = useProjectFormat(),
      matches = useMatches();
    trackOpenEditor(() => props.modelValue);
    const picked = ref<string[]>([]),
      name = ref(''),
      saving = ref(false);
    const categories = computed(() => view.value.protocol.categories);
    const base = computed(() => categories.value.find((c) => c.key === props.category));
    const chosen = computed(() =>
      categories.value.filter((c) => c.key === props.category || picked.value.includes(c.key))
    );
    const obstacle = (key: string) => {
      const node = categories.value.find((c) => c.key === key);
      if (!node) return '';
      // The category the window was opened for explains best what is impossible.
      const others = [...chosen.value].sort(
        (a, b) => Number(b.key === props.category) - Number(a.key === props.category)
      );
      for (const other of others) {
        if (other.key === key) continue;
        const found = projectCategoryObstacle(view.value.protocol, other.key, key);
        if (found?.reason === 'kind') {
          const [continuous, discrete] = node.kind === 'continuous' ? [node, other] : [other, node];
          return t('projects.joinKind', { continuous: continuous.name, discrete: discrete.name });
        }
        if (found)
          return t(
            'projects.joinTogether',
            { chronicles: nameList(found.observationIds), a: other.name, b: node.name },
            found.observationIds.length
          );
      }
      return '';
    };
    const lines = computed(() =>
      categories.value
        .filter((c) => c.key !== props.category)
        .map((node) => ({
          node,
          why: picked.value.includes(node.key) ? '' : obstacle(node.key),
          about: t(
            'projects.inChronicles',
            { n: node.ids.length, total: view.value.rows.filter((r) => !r.secondOf).length },
            node.ids.length
          ),
        }))
        // Those that can be joined first.
        .sort((a, b) => Number(!!a.why) - Number(!!b.why))
    );
    const names = computed(() => {
      const found = new Map<string, (typeof chosen.value)[number]>();
      for (const c of chosen.value) if (!found.has(projectName(c.name))) found.set(projectName(c.name), c);
      return picked.value.length ? [...found.values()] : [];
    });
    const target = computed(() =>
      names.value.length === 1 ? names.value[0] : names.value.find((c) => c.key === name.value)
    );
    const why = computed(() =>
      !picked.value.length ? t('projects.joinWhyPick') : target.value ? '' : t('projects.joinWhyName')
    );
    return {
      base,
      title: nodeTitle,
      lines,
      possible: computed(() => picked.value.length > 0 || lines.value.some((l) => !l.why)),
      picked,
      chosen,
      name,
      names,
      why,
      saving,
      read() {
        const known = new Set(categories.value.map((c) => c.key));
        picked.value = props.proposed.filter((key) => key !== props.category && known.has(key));
        name.value = '';
      },
      toggle(key: string) {
        picked.value = picked.value.includes(key)
          ? picked.value.filter((k) => k !== key)
          : [...picked.value, key];
      },
      async submit() {
        if (saving.value || !target.value) return;
        saving.value = true;
        const { joined } = props;
        try {
          const answer = await matches.join(chosen.value, target.value);
          if (!answer) return;
          emit('update:modelValue', false);
          joined(answer);
        } finally {
          saving.value = false;
        }
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.join {
  p {
    margin: 0 0 10px;
  }
  :deep(.text-uppercase) {
    text-transform: none !important;
  }
}
.join__list {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  max-height: min(340px, 40vh);
  overflow: auto;
  li {
    padding: 4px 0 8px;
    border-top: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
}
.join__about {
  padding-left: 40px;
  font-size: 0.8125rem;
  line-height: 1.4;
  color: var(--text-muted);
}
.join__names {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  margin: 0 0 12px;
  padding: 0;
  border: 0;
  legend {
    padding: 0;
    font-weight: 600;
  }
}
.join .join__hint {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
</style>
