<template>
  <div ref="root" class="board">
    <div v-if="tools" class="board__tools">
      <q-input
        v-if="members.length > 12"
        v-model="search"
        type="search"
        dense
        outlined
        class="board__search"
        :label="$t('observationsList.searchChronicle')"
      />
      <q-btn
        v-if="!live && a.kind !== 'none'"
        outline
        no-caps
        color="accent"
        icon="mdi-playlist-plus"
        :label="$t('compare.addChronicles')"
        @click="pick('')"
      />
      <q-btn
        v-if="helped"
        flat
        no-caps
        color="accent"
        icon="mdi-help-circle-outline"
        :label="$t('compare.helpTitle')"
        @click="openHelp"
      />
      <q-btn
        v-if="canUndo"
        class="board__undo"
        flat
        no-caps
        color="accent"
        icon="mdi-undo"
        :label="$t('compare.undoLast')"
        @click="undo"
      />
    </div>
    <div class="board__said" role="status">{{ said }}</div>

    <p v-if="heir" class="board__heir">
      {{ $t('compare.nowCounts', { name: heir }) }}
      <q-btn
        v-if="canUndo"
        flat
        no-caps
        color="accent"
        icon="mdi-undo"
        :label="$t('compare.undoLast')"
        @click="undo"
      />
    </p>

    <section
      v-if="loose.length"
      class="loose"
      :class="{ 'is-over': over === '' }"
      :aria-label="countText(a, '', word('toSort'))"
      v-on="dropOn('')"
    >
      <b>{{ countText(a, '', word('toSort')) }}</b>
      <p>{{ $t(word('toSortHint'), counted('')) }}</p>
      <ul>
        <board-item
          v-for="o in cut('', loose)"
          :key="o.id"
          v-bind="itemOf(o)"
          v-on="actionsOf(o)"
        >
          <div
            v-if="a.boxes.length <= 3 && !a.second[o.id]"
            class="loose__into"
          >
            <q-btn
              v-for="b in a.boxes"
              :key="b.id"
              outline
              no-caps
              color="accent"
              :label="b.name"
              :aria-label="$t('compare.into', { name: b.name })"
              @click="move(o, b.id)"
            />
          </div>
        </board-item>
      </ul>
      <q-btn
        v-if="cut('', loose).length < loose.length"
        flat
        no-caps
        color="accent"
        :label="$t('projects.seeAll')"
        @click="whole.add('')"
      />
    </section>

    <div
      class="boxes"
      :class="{ 'boxes--list': list, 'boxes--one': a.boxes.length === 1 }"
    >
      <section
        v-for="b in shown"
        :key="b.id"
        class="box"
        :class="{ 'is-over': over === b.id }"
        :data-group="b.id"
        :aria-label="b.name"
        v-on="dropOn(b.id)"
      >
        <header class="box__head">
          <q-btn
            v-if="list"
            flat
            round
            :icon="isOpen(b.id) ? 'mdi-chevron-down' : 'mdi-chevron-right'"
            :data-open="b.id"
            :aria-expanded="isOpen(b.id)"
            :aria-label="$t('compare.openBox', { name: b.name })"
            @click="toggle(b.id)"
          />
          <b v-if="a.kind === 'none'" class="box__name">{{ b.name }}</b>
          <div v-else class="box__label">
            <input
              class="box__name"
              :value="b.name"
              :size="Math.max(b.name.length, 3)"
              maxlength="256"
              :data-box="b.id"
              :aria-label="$t(word('renameBox'))"
              :aria-invalid="taken === b.id"
              @input="taken = ''"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
              @change="named(b, $event)"
            />
            <q-btn
              flat
              round
              size="sm"
              icon="mdi-pencil-outline"
              :aria-label="$t('compare.renameIt', { name: b.name })"
              @click="focus(`[data-box='${b.id}']`)"
            />
          </div>
          <span class="box__count" :class="{ 'box__count--below': !list }">{{
            countText(a, b.id)
          }}</span>
          <q-btn
            v-if="list && !isOpen(b.id) && asks(b.id)"
            flat
            no-caps
            color="accent"
            class="box__asks"
            :label="asks(b.id)"
            :aria-label="asks(b.id) + ' : ' + b.name"
            @click="openAsk(b.id)"
          />
          <q-btn
            v-if="list && !isOpen(b.id)"
            flat
            round
            color="accent"
            icon="mdi-plus"
            :aria-label="$t('compare.pickTitle', { name: b.name })"
            @click="pick(b.id)"
          />
        </header>
        <p v-if="taken === b.id" class="box__taken" role="alert">
          {{ $t(word('sameName')) }}
        </p>
        <template v-if="isOpen(b.id)">
          <p
            v-if="a.kind === 'duo' && rows(b.id).length && !settled(b.id)"
            class="box__hint"
          >
            {{
              $t(
                rows(b.id).length < 2
                  ? 'compare.missingDuo'
                  : 'compare.whichCounts'
              )
            }}
          </p>
          <ul>
            <board-item
              v-for="o in cut(b.id, rows(b.id))"
              :key="o.id"
              v-bind="itemOf(o)"
              v-on="actionsOf(o)"
            />
          </ul>
          <q-btn
            v-if="cut(b.id, rows(b.id)).length < rows(b.id).length"
            flat
            no-caps
            color="accent"
            :label="$t('projects.seeAll')"
            @click="whole.add(b.id)"
          />
          <footer class="box__foot">
            <q-btn
              flat
              no-caps
              color="accent"
              icon="mdi-plus"
              :label="
                $t(
                  a.kind === 'none'
                    ? 'compare.addChronicles'
                    : 'compare.addHere'
                )
              "
              :aria-label="
                a.kind === 'none'
                  ? undefined
                  : $t('compare.addHere') + ' : ' + b.name
              "
              @click="pick(b.id)"
            />
            <q-btn
              v-if="a.boxes.length > (a.kind === 'duo' ? 1 : 2)"
              flat
              round
              class="box__drop"
              icon="mdi-delete-outline"
              :aria-label="$t(word('dropBox')) + ' : ' + b.name"
              @click="drop(b)"
              ><q-tooltip>{{ $t(word('dropBox')) }}</q-tooltip></q-btn
            >
          </footer>
        </template>
      </section>
      <button
        v-if="a.kind !== 'none' && !search.trim()"
        type="button"
        class="box box--new"
        @click="addBox()"
      >
        <q-icon name="mdi-plus" size="20px" />{{
          $t(a.kind === 'duo' ? 'compare.newSession' : 'compare.newBox')
        }}
      </button>
    </div>

    <q-dialog
      :model-value="picking !== null"
      class="actograph-dialog"
      @hide="picking = null"
    >
      <DDialogCard
        class="picking"
        :title="
          picking
            ? $t('compare.pickTitle', { name: nameOf(picking) })
            : $t('compare.addChronicles')
        "
        size="md"
        :cancel-label="$t('compare.cancel')"
        :submit-label="
          picked.length
            ? $t('compare.pickOk', { n: picked.length }, picked.length)
            : $t('compare.pickNone')
        "
        :submit-disable="!picked.length"
        @cancel="picking = null"
        @submit="take"
      >
        <q-spinner
          v-if="loading"
          size="md"
          :aria-label="$t('compare.loading')"
        />
        <chronicle-picker v-else v-model="picked" :items="choices" :a="a" />
      </DDialogCard>
    </q-dialog>
    <help-dialog
      v-if="helping"
      :a="a"
      :items="helpItems"
      :all="all"
      :loading="loading && !members.length"
      @close="helping = false"
      @accept="accept"
    />
  </div>
</template>
<script lang="ts">
import {
  computed,
  defineComponent,
  nextTick,
  reactive,
  ref,
  watch,
  type PropType,
} from 'vue';
import { useI18n } from 'vue-i18n';
import {
  projectName,
  type Arrangement,
  type ProjectCandidate,
  type ProjectLabel,
} from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { askDialog } from 'src/utils/dialog-promise';
import {
  SIDE_BY_SIDE,
  dropBox,
  followers,
  heirOf,
  inBox,
  join,
  openPairs,
  put,
  putInNewBox,
  rename,
  takeOut,
} from './board';
import { useArrangeWords, useCountText, useWhen } from './use-board';
import BoardItem from './BoardItem.vue';
import ChroniclePicker from './ChroniclePicker.vue';
import HelpDialog from './HelpDialog.vue';

/** A long group shows its first chronicles, then all of them on demand. */
const CUT = 30;
/** Groups to fill, when a project is created and in its Groups page. Nothing is
 * placed, named or chosen without a gesture of the user. */
export default defineComponent({
  components: { DDialogCard, BoardItem, ChroniclePicker, HelpDialog },
  props: {
    a: { type: Object as PropType<Arrangement>, required: true },
    /** Chronicles of the project and those that could enter it. */
    all: { type: Array as PropType<ProjectCandidate[]>, required: true },
    /** Chronicles of the same period. */
    pairs: { type: Array as PropType<[number, number][]>, required: true },
    /** Existing project: each gesture is saved. */
    live: Boolean,
    /** Its chronicles are taken out of a project, not left out of a new one. */
    existing: Boolean,
    loading: Boolean,
    canUndo: Boolean,
    /** Chronicles in the order of the project, followed by a list without groups. */
    order: { type: Array as PropType<number[]>, default: undefined },
  },
  emits: ['change', 'undo', 'need', 'open', 'copy'],
  setup(props, { emit }) {
    const { t, locale } = useI18n(),
      words = useArrangeWords(),
      when = useWhen();
    const root = ref<HTMLElement>();
    const said = ref('');
    /** The chronicle that counts since the counted one was removed. */
    const heir = ref('');
    /** With two observers, the groups are sessions. */
    const word = (key: string) =>
      'compare.' + key + (props.a.kind === 'duo' ? 'Duo' : '');
    const nameIn = (id: number) => byId.value.get(id)?.name ?? '';
    /** Group whose new name is already used. */
    const taken = ref('');
    const search = ref('');
    const byId = computed(() => new Map(props.all.map((o) => [o.id, o])));
    const nameOf = (box: string) =>
      props.a.boxes.find((b) => b.id === box)?.name ?? '';
    const sort = (list: ProjectCandidate[]) =>
      list.sort((x, y) =>
        x.name.localeCompare(y.name, locale.value, { numeric: true })
      );
    const rank = computed(() => {
      const order = props.a.kind === 'none' ? props.order ?? [] : [];
      return new Map(order.map((id, i) => [id, i]));
    });
    /** By name, unless the project has its own order. The new ones come last. */
    const inOrder = (list: ProjectCandidate[]) => {
      const at = (o: ProjectCandidate) =>
        rank.value.get(o.id) ?? rank.value.size;
      return sort(list).sort((x, y) => at(x) - at(y));
    };
    const chronicles = (ids: number[]) =>
      ids.flatMap((id) => byId.value.get(id) ?? []);
    /** The other observers come right after the counted chronicle. */
    const content = computed(() => {
      const groups = new Map<string, ProjectCandidate[]>();
      const text = projectName(search.value);
      for (const box of ['', ...props.a.boxes.map((b) => b.id)]) {
        const counted = inBox(props.a, box).filter((id) => !props.a.second[id]);
        groups.set(
          box,
          inOrder(chronicles(counted))
            .flatMap((o) => [
              o,
              ...inOrder(chronicles(followers(props.a, o.id))),
            ])
            .filter((o) => projectName(o.name).includes(text))
        );
      }
      return groups;
    });
    const rows = (box: string) => content.value.get(box) ?? [];
    const members = computed(() => Object.keys(props.a.place));

    // Beyond a few groups, a list in which each one opens.
    const list = computed(() => props.a.boxes.length > SIDE_BY_SIDE);
    const opened = reactive(new Set<string>());
    const whole = reactive(new Set<string>());
    const isOpen = (box: string) =>
      !list.value || opened.has(box) || !!search.value.trim();
    const twins = computed(() => {
      const found = new Map<number, ProjectCandidate>();
      for (const pair of openPairs(props.a, props.pairs)) {
        const [x, y] = sort(chronicles([...pair]));
        if (x && y && !found.has(y.id)) found.set(y.id, x);
      }
      return found;
    });
    const settled = (box: string) =>
      inBox(props.a, box).length > 1 &&
      props.a.place[props.a.counted[box]] === box;

    /** The first one shown: the focus is never lost. */
    async function focus(...selectors: string[]) {
      await nextTick();
      const el = selectors
        .map((x) => root.value?.querySelector<HTMLElement>(x))
        .find(Boolean);
      el?.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
    async function focusItem(id: number) {
      // The new groups are in the props only then.
      await nextTick();
      return focus(
        `[data-chronicle="${id}"] .item__main`,
        `[data-open="${props.a.place[id]}"]`,
        '.board__undo'
      );
    }
    const act = (next: Arrangement, text = '') => {
      taken.value = heir.value = '';
      said.value = text;
      emit('change', next);
    };
    async function addBox(ids: number[] = []) {
      const next = putInNewBox(props.a, words, ids);
      const { id } = next.boxes[next.boxes.length - 1];
      opened.add(id);
      const [first] = ids;
      const group = next.boxes[next.boxes.length - 1].name;
      act(
        next,
        first ? t('compare.moved', { name: nameIn(first), group }) : ''
      );
      await focus(`[data-box="${id}"]`);
    }
    function move(o: ProjectCandidate, box: string | null) {
      if (box === null) return addBox([o.id]);
      const where = box
        ? t('compare.moved', { name: o.name, group: nameOf(box) })
        : t(word('unplaced'), { name: o.name });
      act(put(props.a, [o.id], box), where);
      return focusItem(o.id);
    }
    /** A session said by hand: videos coded at different times, for example. */
    async function session(o: ProjectCandidate) {
      const items = sort(
        props.all.filter(
          (x) =>
            x.id !== o.id &&
            props.a.place[x.id] !== undefined &&
            !props.a.second[x.id]
        )
      ).map((x) => ({ value: String(x.id), label: `${x.name} (${when(x)})` }));
      const reference = await askDialog<string>({
        title: t('projects.secondOf'),
        message: t('projects.secondOfHint', { name: o.name }),
        cancel: { label: t('dialogs.cancel'), noCaps: true, flat: true },
        options: { type: 'radio', model: '', items, isValid: (id) => !!id },
      });
      if (reference === null) return;
      const id = Number(reference);
      act(
        join(props.a, id, o.id),
        t('compare.joined', { name: o.name, reference: nameIn(id) })
      );
    }

    const picking = ref<string | null>(null);
    const picked = ref<number[]>([]);
    const helping = ref(false);
    function named(b: ProjectLabel, e: Event) {
      const input = e.target as HTMLInputElement;
      const name = input.value.trim();
      const next =
        name && name !== b.name ? rename(props.a, b.id, name) : undefined;
      taken.value = next === null ? b.id : '';
      if (next) act(next);
      else input.value = b.name;
    }

    const held = ref<number>();
    const over = ref<string>();
    const mouse = window.matchMedia?.('(pointer: fine)').matches ?? false;
    watch(
      () => props.a.kind,
      () => {
        opened.clear();
        whole.clear();
        search.value = heir.value = '';
      }
    );
    return {
      root,
      said,
      search,
      members,
      nameOf,
      rows,
      list,
      whole,
      isOpen,
      settled,
      act,
      word,
      heir,
      focus,
      countText: useCountText(),
      openAsk: (box: string) => {
        opened.add(box);
        const inside = `[data-group="${box}"]`;
        void focus(
          `${inside} .same__answer`,
          `${inside} .q-radio`,
          `[data-open="${box}"]`
        );
      },
      drop: ({ id, name }: ProjectLabel) => {
        act(dropBox(props.a, id), t(word('droppedBox'), { name }));
        void focus('.board__undo');
      },
      move,
      addBox,
      named,
      taken,
      picking,
      picked,
      helping,
      over,
      tools: computed(
        () =>
          props.canUndo ||
          members.value.length > 12 ||
          !props.live ||
          props.a.kind !== 'none'
      ),
      helped: computed(
        () =>
          props.a.kind !== 'none' &&
          props.a.kind !== 'duo' &&
          (!props.live || members.value.length > 0)
      ),
      loose: computed(() => rows('')),
      shown: computed(() =>
        search.value.trim()
          ? props.a.boxes.filter((b) => rows(b.id).length)
          : props.a.boxes
      ),
      cut: (box: string, found: ProjectCandidate[]) =>
        whole.has(box) || search.value.trim()
          ? found
          : found.slice(0, box ? CUT : 6),
      counted: (box: string) =>
        inBox(props.a, box).filter((id) => !props.a.second[id]).length,
      /** What a closed group still waits for. */
      asks: (box: string) => {
        const found = rows(box);
        if (props.a.kind === 'duo') {
          if (!found.length || settled(box)) return '';
          return found.length > 1
            ? t('compare.askCount', 1)
            : t('compare.toComplete');
        }
        const n = found.filter((o) => twins.value.has(o.id)).length;
        return n ? t('compare.askCount', n) : '';
      },
      toggle: (box: string) =>
        opened.has(box) ? opened.delete(box) : opened.add(box),
      undo: () => {
        said.value = t('compare.undone');
        heir.value = '';
        emit('undo');
      },
      itemOf: (o: ProjectCandidate) => ({
        a: props.a,
        o,
        live: props.live,
        existing: props.existing,
        twin: twins.value.get(o.id),
        reference: nameIn(props.a.second[o.id]),
        draggable: mouse && !props.a.second[o.id] && props.a.kind !== 'none',
      }),
      actionsOf: (o: ProjectCandidate) => ({
        act: (next: Arrangement, text: string) => {
          act(next, text);
          void focusItem(o.id);
        },
        move: (box: string | null) => move(o, box),
        remove: (id: number) => {
          const next = heirOf(props.a, id);
          const name = next === undefined ? '' : nameIn(next);
          act(
            takeOut(props.a, id),
            [
              t('compare.removed', { name: nameIn(id) }),
              name && t('compare.nowCounts', { name }),
            ].join(' ')
          );
          heir.value = name;
          void focus('.board__undo');
        },
        session: () => session(o),
        open: () => emit('open', o.id),
        copy: () => emit('copy', o),
        dragstart: (e: DragEvent) => {
          held.value = o.id;
          e.dataTransfer?.setData('text/plain', o.name);
        },
        dragend: () => (held.value = over.value = undefined),
      }),
      dropOn: (box: string) => ({
        dragover: (e: DragEvent) => {
          if (held.value === undefined) return;
          e.preventDefault();
          over.value = box;
        },
        dragleave: (e: DragEvent) => {
          if (
            !(e.currentTarget as Node).contains(e.relatedTarget as Node | null)
          )
            over.value = undefined;
        },
        drop: (e: DragEvent) => {
          e.preventDefault();
          const o = byId.value.get(held.value ?? 0);
          held.value = over.value = undefined;
          if (o && props.a.place[o.id] !== box) void move(o, box);
        },
      }),
      pick: (box: string) => {
        picked.value = [];
        picking.value = box;
        emit('need');
      },
      // The other observers follow the counted chronicle of their session.
      choices: computed(() =>
        props.all.filter(
          (o) =>
            !props.a.second[o.id] &&
            (picking.value
              ? props.a.place[o.id] !== picking.value
              : props.a.place[o.id] === undefined)
        )
      ),
      take: () => {
        const box = picking.value ?? '';
        if (box) opened.add(box);
        const { length, 0: first } = picked.value;
        const name = nameIn(first);
        const one = box
          ? t('compare.moved', { name, group: nameOf(box) })
          : t('compare.pickOne', { name });
        act(
          put(props.a, picked.value, box),
          length > 1 ? t('compare.pickDone', length) : one
        );
        picking.value = null;
      },
      openHelp: () => {
        helping.value = true;
        if (!members.value.length) emit('need');
      },
      helpItems: computed(() =>
        // Once there are chronicles, the help only sorts those.
        props.all.filter(
          (o) =>
            !props.a.second[o.id] &&
            (!members.value.length || props.a.place[o.id] !== undefined)
        )
      ),
      accept: (next: Arrangement, text: string) => {
        helping.value = false;
        act(next, text);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.board__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  .q-btn {
    min-height: 40px;
    padding: 4px 12px 4px 8px;
    font-weight: 500;
  }
}
.board__search {
  flex: 1 1 220px;
  max-width: 360px;
}
.board__said {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
ul {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
}
.picking {
  :deep(.q-btn) {
    min-height: 40px;
  }
  :deep(.text-uppercase) {
    text-transform: none !important;
  }
}
.board__heir {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  margin: 0 0 12px;
  padding: 4px 12px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
  overflow-wrap: anywhere;
  .q-btn {
    min-height: 40px;
  }
}
.loose {
  margin-bottom: 14px;
  padding: 10px 12px;
  border: 1px solid var(--notice-line);
  border-radius: 10px;
  background: var(--notice-bg);
  color: var(--notice-text);
  p {
    margin: 0 0 8px;
    font-size: 0.8125rem;
  }
}
.loose__into {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 8px 6px;
  .q-btn {
    min-height: 40px;
    padding: 4px 12px;
    overflow-wrap: anywhere;
  }
}
.boxes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr));
  gap: 12px;
  align-items: start;
}
.boxes--one {
  grid-template-columns: minmax(0, 560px) minmax(160px, 250px);
}
.boxes--list {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  max-width: 760px;
}
.box {
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--tint);
}
.boxes--list .box {
  padding: 4px 8px;
}
.is-over {
  outline: 2px solid var(--accent-text);
}
.box__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
  min-height: 44px;
  .q-btn--round {
    flex: none;
    width: 40px;
    height: 40px;
    min-height: 40px;
  }
}
.box__name {
  min-width: 0;
  min-height: 40px;
  padding: 4px 6px;
  border: 0;
  border-bottom: 1px dashed var(--control);
  border-radius: 4px 4px 0 0;
  background: none;
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  text-overflow: ellipsis;
  color: var(--text-strong);
}
b.box__name {
  border: 0;
  line-height: 32px;
}
/* The pencil stays next to the name, away from the number of chronicles. */
.box__label {
  display: flex;
  flex: 1 1 110px;
  align-items: center;
  min-width: 0;
  color: var(--text-muted);
}
input.box__name:focus {
  outline: 2px solid var(--accent-text);
}
.box__count--below {
  width: 100%;
  padding: 4px 6px 6px;
}
.box__asks {
  min-height: 40px;
  padding: 4px 8px;
  font-weight: 600;
  text-decoration: underline;
}
/* On a phone, the number and the question go below the name. */
@media (max-width: 500px) {
  .boxes--list {
    .box__label {
      flex-basis: calc(100% - 100px);
    }
    .box__count,
    .box__asks {
      order: 1;
    }
    .box__count {
      margin-left: 52px;
    }
  }
}
.box__drop {
  color: var(--text-muted);
}
.box__count {
  flex: 0 1 auto;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.box__hint,
.box__taken {
  margin: 4px 6px 8px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.box__taken {
  color: var(--danger-text);
}
.box__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  .q-btn {
    min-height: 40px;
    padding: 4px 8px;
  }
  :deep(.q-btn__content) {
    flex-wrap: nowrap;
  }
  :deep(.on-left) {
    margin-right: 6px;
  }
}
.box--new {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 60px;
  border-style: dashed;
  background: none;
  font: inherit;
  font-weight: 500;
  color: var(--accent-text);
  cursor: pointer;
}
.boxes--list .box--new {
  min-height: 48px;
}
@media (max-width: 599px) {
  .boxes,
  .boxes--one {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
