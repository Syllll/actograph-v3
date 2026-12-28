<template>
  <li class="item" :class="{ 'item--second': second }" :data-chronicle="o.id">
    <div class="item__row">
      <q-radio
        v-if="choice"
        :model-value="a.counted[box]"
        :val="o.id"
        color="accent"
        :aria-label="$t('compare.useOne', { name: o.name })"
        @update:model-value="
          $emit(
            'act',
            count(a, box, o.id),
            $t('compare.nowCounts', { name: o.name })
          )
        "
      />
      <button type="button" class="item__main" aria-haspopup="true">
        <span class="item__text">
          <b>{{ o.name }}</b>
          <span>{{ when(o) }}</span>
          <span v-if="role">{{ $t('compare.' + role) }}</span>
          <span v-if="note" class="item__note"
            ><q-icon name="warning" />{{ $t('projects.' + note) }}</span
          >
        </span>
        <q-icon name="mdi-chevron-down" size="20px" class="item__more" />
        <q-menu
          ref="popup"
          :transition-duration="0"
          max-width="min(360px, 92vw)"
          max-height="70vh"
          @show="reach(0)"
          @hide="search = ''"
        >
          <div class="menu__title">{{ o.name }}</div>
          <q-list
            ref="list"
            class="menu"
            @keydown.down.prevent="reach(1)"
            @keydown.up.prevent="reach(-1)"
          >
            <template v-if="second">
              <q-item
                clickable
                @click="
                  run(
                    'act',
                    join(a, o.id, second),
                    $t('compare.nowCounts', { name: o.name })
                  )
                "
              >
                <q-item-section>{{
                  $t('compare.useThis', { name: reference })
                }}</q-item-section>
              </q-item>
              <q-item
                clickable
                @click="run('act', detach(a, o.id), separated(reference))"
              >
                <q-item-section>{{
                  $t('compare.detach', { name: reference })
                }}</q-item-section>
              </q-item>
            </template>
            <template v-else-if="a.kind !== 'none'">
              <q-input
                v-if="a.boxes.length > 8"
                v-model="search"
                type="search"
                dense
                outlined
                class="menu__search"
                :label="$t('compare.searchGroup' + duo)"
              />
              <q-item
                v-for="b in targets"
                :key="b.id"
                clickable
                @click="run('move', b.id)"
              >
                <q-item-section>{{
                  $t('compare.into', { name: b.name })
                }}</q-item-section>
              </q-item>
              <q-item clickable @click="run('move', null)">
                <q-item-section>{{
                  $t(
                    a.kind === 'duo'
                      ? 'compare.intoNewSession'
                      : 'compare.intoNew'
                  )
                }}</q-item-section>
              </q-item>
              <q-item v-if="box" clickable @click="run('move', '')">
                <q-item-section>{{
                  $t('compare.unplace' + duo)
                }}</q-item-section>
              </q-item>
            </template>
            <q-separator v-if="second || a.kind !== 'none'" />
            <q-item v-if="live" clickable @click="run('open')">
              <q-item-section>{{ $t('compare.openChron') }}</q-item-section>
            </q-item>
            <q-item
              v-if="a.kind !== 'duo' && !second && others"
              clickable
              @click="run('session')"
            >
              <q-item-section>{{ $t('projects.secondOf') }}</q-item-section>
            </q-item>
            <q-item v-if="live" clickable @click="run('copy')">
              <q-item-section>{{
                $t('chronicleActions.copyMenu')
              }}</q-item-section>
            </q-item>
            <q-item clickable @click="run('remove', o.id)">
              <q-item-section>{{
                $t(existing ? 'compare.takeOut' : 'compare.leave')
              }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </button>
      <slot />
    </div>
    <same-period
      v-if="twin"
      :key="twin.id"
      :pair="[twin, o]"
      @apart="$emit('act', keepApart(a, twin.id, o.id), separated(twin.name))"
      @count="same"
      @remove="(id) => $emit('remove', id)"
    />
  </li>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  projectName,
  type Arrangement,
  type ProjectCandidate,
  type ProjectChronicle,
} from '@actograph/core';
import { count, detach, followers, inBox, join, keepApart } from './board';
import { useWhen } from './use-board';
import SamePeriod from './SamePeriod.vue';

/** One chronicle of the groups. Touching it opens what can be done with it. */
export default defineComponent({
  components: { SamePeriod },
  props: {
    a: { type: Object as PropType<Arrangement>, required: true },
    o: {
      type: Object as PropType<
        ProjectCandidate & Partial<Pick<ProjectChronicle, 'status'>>
      >,
      required: true,
    },
    /** Chronicle of the same period, while the user has not said what they show. */
    twin: { type: Object as PropType<ProjectCandidate>, default: undefined },
    /** Name of the counted chronicle of its session. */
    reference: { type: String, default: '' },
    live: Boolean,
    existing: Boolean,
  },
  emits: ['act', 'move', 'remove', 'session', 'open', 'copy'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      when = useWhen();
    const popup = ref<{ hide: () => void }>();
    const search = ref('');
    const list = ref<{ $el: HTMLElement }>();
    /** The arrows go through the menu. From the search field, down goes to the first line. */
    function reach(step: number) {
      const lines = [
        ...(list.value?.$el.querySelectorAll<HTMLElement>('.q-item') ?? []),
      ];
      const at = lines.indexOf(document.activeElement as HTMLElement);
      const to = at < 0 ? 0 : (at + step + lines.length) % lines.length;
      lines[to]?.focus();
    }
    const box = computed(() => props.a.place[props.o.id] ?? '');
    const second = computed(() => props.a.second[props.o.id]);
    const choice = computed(
      () =>
        props.a.kind === 'duo' &&
        !!box.value &&
        inBox(props.a, box.value).length > 1
    );
    return {
      popup,
      /** The menu closes first: its lines can change with the gesture. */
      run: (
        event: 'act' | 'move' | 'remove' | 'session' | 'open' | 'copy',
        ...args: unknown[]
      ) => {
        popup.value?.hide();
        emit(event, ...args);
      },
      duo: computed(() => (props.a.kind === 'duo' ? 'Duo' : '')),
      separated: (other: string) =>
        t('compare.separated', { name: props.o.name, other }),
      same: (id: number) => {
        const twin = props.twin;
        if (!twin) return;
        const [kept, other] =
          id === twin.id ? [twin, props.o] : [props.o, twin];
        emit(
          'act',
          join(props.a, kept.id, other.id),
          t('compare.joined', { name: other.name, reference: kept.name })
        );
      },
      count,
      detach,
      join,
      keepApart,
      search,
      list,
      reach,
      box,
      second,
      choice,
      targets: computed(() =>
        props.a.boxes.filter(
          (b) =>
            b.id !== box.value &&
            projectName(b.name).includes(projectName(search.value))
        )
      ),
      others: computed(() =>
        Object.keys(props.a.place).some(
          (id) => +id !== props.o.id && !props.a.second[+id]
        )
      ),
      when,
      role: computed(() => {
        const counted = props.a.counted[box.value];
        if (second.value || (choice.value && counted && counted !== props.o.id))
          return 'second';
        return choice.value
          ? counted && 'reference'
          : followers(props.a, props.o.id).length && 'reference';
      }),
      note: computed(() => {
        const { unreadable, empty, status } = props.o;
        if (unreadable) return 'unreadable';
        return empty ? 'empty' : status && status !== 'ready' && status;
      }),
    };
  },
});
</script>
<style lang="scss" scoped>
.item {
  list-style: none;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  &[draggable='true'] {
    cursor: grab;
  }
}
.item--second {
  margin-left: 18px;
  border-style: dashed;
}
.item__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
.item__main {
  display: flex;
  flex: 1 1 150px;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 48px;
  padding: 6px 10px;
  border: 0;
  border-radius: 8px;
  background: none;
  font: inherit;
  color: var(--text-strong);
  text-align: left;
  cursor: pointer;
  &:hover {
    background: var(--tint);
  }
  &:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
}
.item__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  line-height: 1.35;
  overflow-wrap: anywhere;
  b {
    font-weight: 600;
  }
  > span {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
}
.item__text > .item__note {
  color: var(--text-strong);
  .q-icon {
    margin-right: 4px;
  }
}
.item__more {
  flex: none;
  color: var(--text-muted);
}
.menu__title {
  padding: 10px 16px 6px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.menu__search {
  margin: 0 12px 6px;
}
.menu .q-item {
  min-height: 42px;
}
</style>
