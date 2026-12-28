<template>
  <q-footer bordered class="mobile-footer bg-secondary text-text" :height-hint="64">
    <nav class="mobile-nav" :aria-label="$t('web.mobile.navigation')">
      <button
        type="button"
        :aria-current="$route.name === 'user_home' ? 'page' : undefined"
        :aria-label="$t('chronicle.home')"
        @click="$router.push({ name: 'user_home' })"
      >
        <q-icon name="mdi-book-multiple-outline" />
        {{ $t('web.mobile.home') }}
      </button>
      <template v-if="chronicle">
        <button
          v-for="step in primarySteps"
          :key="step.key"
          type="button"
          :aria-label="step.label"
          :aria-current="step.isActive() ? 'page' : undefined"
          :aria-disabled="step.disabled"
          :title="step.tooltip || step.label"
          @click="$emit('navigate', step)"
        >
          <q-icon :name="step.icon" />
          {{ shortLabel(step) }}
        </button>
      </template>
      <template v-else-if="project">
        <button
          v-for="step in p.steps.value"
          :key="step.key"
          type="button"
          :aria-label="step.label"
          :aria-current="step.isActive() ? 'page' : undefined"
          @click="step.go()"
        >
          <span class="nav-icon-host"
            ><q-icon :name="step.icon" /><i v-if="step.badge" class="nav-dot"
          /></span>
          {{ step.short }}
        </button>
      </template>
      <template v-else>
        <button type="button" :aria-label="$t('chronicle.newChronicle')" @click="actions.createObservation">
          <q-icon name="mdi-plus-circle-outline" />
          {{ $t('web.mobile.create') }}
        </button>
        <button
          type="button"
          :aria-label="$t('chronicle.importFromFile')"
          @click="actions.importObservation"
        >
          <q-icon name="mdi-file-import-outline" />
          {{ $t('chronicle.importShort') }}
        </button>
        <button type="button" @click="$emit('help')">
          <q-icon name="mdi-help-circle-outline" />
          {{ $t('drawer.help') }}
        </button>
      </template>
      <button type="button" aria-haspopup="dialog" :aria-expanded="open" @click="open = true">
        <q-icon name="mdi-menu" />
        {{ $t('web.mobile.menu') }}
      </button>
    </nav>
  </q-footer>
  <q-dialog v-model="open" position="bottom" :aria-label="$t('web.mobile.menu')">
    <q-card class="mobile-sheet bg-secondary text-text">
      <div class="row items-center no-wrap q-pl-md q-pr-sm q-py-sm">
        <q-icon name="mdi-account-circle-outline" size="30px" class="q-mr-sm" />
        <div class="col">
          <div class="text-weight-medium ellipsis">{{ account }}</div>
          <div class="text-caption">{{ access }}</div>
        </div>
        <q-btn round flat icon="close" :aria-label="$t('web.mobile.close')" v-close-popup />
      </div>
      <q-list>
        <template v-if="project && !chronicle">
          <q-separator />
          <div class="sheet-chronicle text-weight-medium q-px-md q-py-sm">
            <div>{{ project.name }}</div>
            <project-chip size="md" />
          </div>
          <q-item
            v-for="item in projectItems"
            :key="item.label"
            clickable
            v-close-popup
            @click="item.run()"
          >
            <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
            <q-item-section>{{ item.label }}</q-item-section>
          </q-item>
        </template>
        <template v-if="chronicle">
          <q-separator />
          <q-item v-if="project" clickable v-close-popup @click="p.back()"
            ><q-item-section avatar><q-icon name="mdi-arrow-left" /></q-item-section
            ><q-item-section>{{ $t('projects.return') }}</q-item-section></q-item
          >
          <div class="sheet-chronicle text-weight-medium q-px-md q-py-sm">
            <div>{{ chronicle }}</div>
            <!-- Le menu se ferme avant de laisser la place au changement de type. -->
            <chronicle-type-chip
              size="md"
              clickable
              class="q-mx-none q-mb-none"
              @change-type="open = false"
            />
          </div>
          <q-item v-for="item in fileItems" :key="item.label" clickable v-close-popup @click="item.run()">
            <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
            <q-item-section>{{ item.label }}</q-item-section>
          </q-item>
        </template>
        <q-separator />
        <q-item clickable v-close-popup @click="$emit('preferences')">
          <q-item-section avatar><q-icon name="mdi-cog-outline" /></q-item-section>
          <q-item-section>{{ $t('drawer.preferences') }}</q-item-section>
        </q-item>
        <q-item clickable v-close-popup @click="$emit('help')">
          <q-item-section avatar><q-icon name="mdi-help-circle-outline" /></q-item-section>
          <q-item-section>{{ $t('drawer.help') }}</q-item-section>
        </q-item>
        <q-item clickable v-close-popup :to="{ name: 'web_privacy' }" target="_blank" rel="noopener">
          <q-item-section avatar><q-icon name="mdi-shield-lock-outline" /></q-item-section>
          <q-item-section>{{ $t('web.privacy') }}</q-item-section>
        </q-item>
        <q-separator />
        <q-item clickable v-close-popup @click="$emit('logout')">
          <q-item-section avatar><q-icon name="logout" /></q-item-section>
          <q-item-section>{{ $t('web.signOut') }}</q-item-section>
        </q-item>
      </q-list>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import ProjectChip from 'src/pages/userspace/project/ProjectChip.vue';
import { current as project } from 'src/composables/use-projects/data';
import { useProjects, editor } from 'src/composables/use-projects';
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import type { ChronicleNavStep } from 'src/composables/use-chronicle-navigation';
import { requestChronicleTypeChange } from 'src/chronicle-types/type-change-request';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';

export default defineComponent({
  components: { ChronicleTypeChip, ProjectChip },
  props: {
    account: String,
    access: String,
    chronicle: String,
    steps: { type: Array as PropType<ChronicleNavStep[]>, required: true },
  },
  emits: ['navigate', 'close-chronicle', 'help', 'preferences', 'logout'],
  setup(props, { emit }) {
    const { t } = useI18n();
    const p = useProjects();
    const actions = useChronicleActions(p.importProject);
    const open = ref(false);
    const projectItems = computed(() => [
      {
        label: t('projects.add'),
        icon: 'mdi-playlist-plus',
        run: () => {
          editor.value = { mode: 'add', id: project.value?.id };
        },
      },
      { label: t('projects.export'), icon: 'mdi-download', run: () => p.exportProject() },
      { label: t('projects.close'), icon: 'mdi-folder-remove-outline', run: () => p.close() },
      {
        label: t('projects.new'),
        icon: 'mdi-folder-plus-outline',
        run: () => {
          editor.value = { mode: 'create' };
        },
      },
    ]);
    const shortLabel = (step: ChronicleNavStep) => {
      if (step.key === 'observation') return t('web.mobile.observe');
      if (step.key === 'statistics') return t('web.mobile.stats');
      return step.label;
    };
    const fileItems = computed(() => [
      {
        label: t('chronicle.saveAs'),
        icon: 'mdi-content-duplicate',
        run: () => actions.saveAsObservation(),
      },
      { label: t('chronicleTypes.change'), icon: 'mdi-swap-horizontal', run: requestChronicleTypeChange },
      { label: t('chronicle.export'), icon: 'mdi-download', run: actions.exportObservation },
      { label: t('chronicle.merge'), icon: 'merge_type', run: actions.mergeObservations },
      {
        label: t('chronicle.closeActiveTooltip'),
        icon: 'mdi-book-remove-outline',
        run: () => emit('close-chronicle'),
      },
      {
        label: t('chronicle.newChronicle'),
        icon: 'mdi-plus-circle-outline',
        run: actions.createObservation,
      },
      {
        label: t('projects.new'),
        icon: 'mdi-folder-plus-outline',
        run: () => {
          editor.value = { mode: 'create' };
        },
      },
      {
        label: t('chronicle.importFromFile'),
        icon: 'mdi-file-import-outline',
        run: actions.importObservation,
      },
    ]);
    // Barre du bas : les étapes seulement, sans les entrées discrètes.
    const primarySteps = computed(() => props.steps.filter((step) => !step.secondary));
    return { p, project, projectItems, actions, open, shortLabel, fileItems, primarySteps };
  },
});
</script>

<style scoped lang="scss">
.mobile-footer {
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
}

.mobile-nav {
  display: grid;
  grid-auto-flow: column;
  // A label never overflows its cell: columns grow from their text.
  grid-auto-columns: minmax(max-content, 1fr);

  button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 62px;
    padding: 4px 0;
    background: transparent;
    border: 0;
    color: inherit;
    font-weight: 500;
    line-height: 1.2;
    font-family: inherit;
    font-size: clamp(10px, 2.95vw, 13px);
    cursor: pointer;
    touch-action: manipulation;
  }

  .q-icon {
    font-size: 23px;
    width: 44px;
    height: 28px;
    border-radius: 16px;
  }

  [aria-current],
  [aria-expanded='true'] {
    font-weight: 700;

    .q-icon {
      color: white;
      background: var(--accent-strong);
    }
  }

  .nav-icon-host {
    position: relative;
    display: flex;
  }
  .nav-dot {
    position: absolute;
    top: 1px;
    right: 6px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--accent);
    border: 1.5px solid var(--secondary);
  }

  [aria-disabled='true'] {
    opacity: 0.48;
  }

  @media (max-height: 480px) {
    button {
      min-height: 48px;
      gap: 1px;
    }
    .q-icon {
      height: 24px;
      font-size: 21px;
    }
  }
}

.mobile-sheet {
  width: min(100%, 520px);
  border-radius: 20px 20px 0 0;
  padding-bottom: env(safe-area-inset-bottom);
  max-height: 86dvh;
  overscroll-behavior: contain;

  .q-item__section--avatar {
    min-width: 42px;
  }
  .sheet-chronicle {
    overflow-wrap: anywhere;
    background: color-mix(in srgb, var(--accent) 12%, var(--secondary));
  }
}
</style>
