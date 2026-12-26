<template>
  <MobileNavigation
    v-if="compactWorkspace"
    :account="computedState.accountLabel.value"
    :access="computedState.accountCaption.value"
    :chronicle="computedState.chronicleDisplayName.value"
    :steps="chronicleNav.steps.value"
    @navigate="methods.handleNavStep"
    @close-chronicle="methods.confirmCloseChronicle"
    @help="methods.openHelpDialog"
    @preferences="methods.openPreferencesDialog"
    @logout="methods.logout"
  />
  <q-drawer
    v-else
    v-model="drawer.sharedState.showDrawer"
    show-if-above
    :mini="computedState.isMiniRail.value"
    :width="250"
    :mini-width="64"
    :breakpoint="drawerBreakpointPx"
    elevated
    bordered
    behavior="desktop"
    class="bg-secondary"
    :class="{ 'is-mini': computedState.isMiniRail.value }"
  >
    <div class="fit overflow-hidden">
      <div class="fit column">
        <div
          class="row no-wrap q-pt-sm"
          :class="
            computedState.isMiniRail.value
              ? 'justify-center q-px-xs q-pb-xs'
              : computedState.isDesktopDrawer.value
                ? 'items-start q-px-sm q-pb-sm'
                : 'justify-center q-px-md q-pb-md'
          "
        >
          <div
            v-show="!computedState.isMiniRail.value"
            class="column items-center"
            :class="computedState.isDesktopDrawer.value ? 'col q-px-sm' : ''"
          >
            <Logo />
            <div
              class="q-mt-xs full-width row justify-center"
              :class="{ 'cursor-pointer': !isWeb && !isDesktopTest }"
              @click="methods.goToLicense"
            >
              <LicenseBadge />
            </div>
          </div>
          <div v-if="computedState.isDesktopDrawer.value" class="col-auto">
            <q-btn
              flat
              dense
              round
              size="sm"
              color="grey-8"
              :icon="
                computedState.isMiniRail.value
                  ? 'mdi-chevron-right'
                  : 'mdi-chevron-left'
              "
              :aria-label="
                computedState.isMiniRail.value
                  ? $t('drawer.expandMenu')
                  : $t('drawer.collapseMenu')
              "
              :aria-expanded="computedState.isMiniRail.value ? 'false' : 'true'"
              @click="methods.toggleMini"
            >
              <q-tooltip
                anchor="center right"
                self="center left"
                :offset="[8, 0]"
              >
                {{
                  computedState.isMiniRail.value
                    ? $t('drawer.expandMenu')
                    : $t('drawer.collapseMenu')
                }}
              </q-tooltip>
            </q-btn>
          </div>
        </div>

        <q-separator />

        <q-list dense class="q-py-sm">
          <q-item
            clickable
            v-ripple
            :aria-label="
              computedState.isMiniRail.value ? $t('chronicle.newChronicle') : undefined
            "
            @click="chronicleActions.createObservation"
          >
            <q-item-section avatar>
              <q-icon name="mdi-plus-circle-outline" size="sm" />
            </q-item-section>
            <q-item-section>
              {{ $t('chronicle.newChronicle') }}
              <q-tooltip v-if="!computedState.isMiniRail.value">
                {{ $t('chronicle.newChronicleTooltip') }}
              </q-tooltip>
            </q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ $t('chronicle.newChronicle') }}
            </q-tooltip>
          </q-item>
          <q-item clickable v-ripple :aria-label="$t('projects.new')" @click="editor = { mode: 'create' }">
            <q-item-section avatar><q-icon name="mdi-folder-plus-outline" size="sm" /></q-item-section>
            <q-item-section>{{ $t('projects.new') }}<q-tooltip v-if="!computedState.isMiniRail.value">{{ $t('projects.intro') }}</q-tooltip></q-item-section>
          </q-item>
          <q-item
            clickable
            v-ripple
            :aria-label="
              computedState.isMiniRail.value
                ? $t('chronicle.importFromFile')
                : undefined
            "
            @click="chronicleActions.importObservation"
          >
            <q-item-section avatar>
              <q-icon name="mdi-file-import-outline" size="sm" />
            </q-item-section>
            <q-item-section>
              {{ $t('chronicle.importFromFile') }}
              <q-tooltip v-if="!computedState.isMiniRail.value">
                {{ $t('chronicle.importChronicleTooltip') }}
              </q-tooltip>
            </q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ $t('chronicle.importFromFile') }}
            </q-tooltip>
          </q-item>
          <q-item
            v-if="cloudEnabled"
            clickable
            v-ripple
            :aria-label="
              computedState.isMiniRail.value
                ? $t('chronicle.importFromCloud')
                : undefined
            "
            @click="chronicleActions.openCloud"
          >
            <q-item-section avatar>
              <q-icon name="mdi-cloud-download-outline" size="sm" />
            </q-item-section>
            <q-item-section>
              {{ $t('chronicle.importFromCloud') }}
              <q-tooltip v-if="!computedState.isMiniRail.value">
                {{ $t('chronicle.importFromCloudTooltip') }}
              </q-tooltip>
            </q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ $t('chronicle.importFromCloud') }}
            </q-tooltip>
          </q-item>
        </q-list>

        <q-separator />

        <div class="col relative-position drawer-nav-scroll">
        <q-scroll-area ref="navScroll" class="fit" @scroll="onNavScroll">
          <q-list class="q-py-xs">
            <template
              v-for="(menuItem, index) in computedState.menuList.value"
              :key="index"
            >
              <q-item
                dense
                clickable
                :active="menuItem.isActive()"
                v-ripple
                :aria-label="
                  computedState.isMiniRail.value ? menuItem.label : undefined
                "
                @click="menuItem.action()"
                active-class="active"
              >
                <q-item-section avatar>
                  <q-icon :name="menuItem.icon" />
                </q-item-section>
                <q-item-section>
                  {{ menuItem.label }}
                </q-item-section>
                <q-tooltip
                  v-if="computedState.isMiniRail.value"
                  anchor="center right"
                  self="center left"
                  :offset="[8, 0]"
                >
                  {{ menuItem.label }}
                </q-tooltip>
              </q-item>
              <q-separator :key="'sep' + index" v-if="menuItem.separator" />
            </template>

            <ProjectNavCard :mini="computedState.isMiniRail.value" />
            <!-- Active chronicle: grouped card so the open file stands out from global nav -->
            <div
              v-if="observation.sharedState.currentObservation"
              class="chronicle-nav-block"
              role="group"
              :aria-label="computedState.chronicleDisplayName.value ?? ''"
            >
              <q-item class="chronicle-header-item">
                <q-item-section avatar>
                  <q-icon name="mdi-book-open-variant" />
                </q-item-section>
                <q-item-section>
                  <q-item-label lines="1" class="text-weight-medium">
                    {{ computedState.chronicleDisplayName.value ?? '' }}
                    <!-- Sur le nom seul : la puce a sa propre info-bulle. -->
                    <q-tooltip
                      v-if="
                        !computedState.isMiniRail.value &&
                        computedState.chronicleNameNeedsTooltip.value
                      "
                      anchor="center right"
                      self="center left"
                    >
                      {{ observation.sharedState.currentObservation.name }}
                    </q-tooltip>
                  </q-item-label>
                  <div v-if="!computedState.isMiniRail.value">
                    <chronicle-type-chip clickable class="q-mx-none q-mb-none" />
                  </div>
                </q-item-section>
                <q-item-section side>
                  <q-btn
                    flat
                    round
                    dense
                    size="sm"
                    icon="close"
                    color="grey-7"
                    :aria-label="$t('chronicle.closeActiveTooltip')"
                    @click.stop="methods.confirmCloseChronicle"
                  >
                    <q-tooltip>{{ $t('chronicle.closeActiveTooltip') }}</q-tooltip>
                  </q-btn>
                </q-item-section>
                <q-tooltip
                  v-if="computedState.isMiniRail.value"
                  anchor="center right"
                  self="center left"
                  :offset="[8, 0]"
                >
                  {{ computedState.chronicleDisplayName.value ?? '' }}
                  <div v-if="chronicleType.presentation.value">
                    {{ $t(chronicleType.presentation.value.labelKey) }}
                  </div>
                </q-tooltip>
              </q-item>

              <div class="chronicle-subitems">
                <q-list dense>
                  <template
                    v-for="step in chronicleNav.steps.value"
                    :key="step.key"
                  >
                    <q-item
                      clickable
                      :active="step.isActive()"
                      v-ripple
                      :aria-label="
                        computedState.isMiniRail.value
                          ? step.tooltip || step.label
                          : undefined
                      "
                      @click="methods.handleNavStep(step)"
                      active-class="active"
                      :disable="step.disabled"
                    >
                      <q-item-section avatar>
                        <q-icon :name="step.icon" size="sm" />
                      </q-item-section>
                      <q-item-section>
                        {{ step.label }}
                        <q-tooltip v-if="!computedState.isMiniRail.value && step.tooltip">
                          {{ step.tooltip }}
                        </q-tooltip>
                      </q-item-section>
                      <q-tooltip
                        v-if="computedState.isMiniRail.value"
                        anchor="center right"
                        self="center left"
                        :offset="[8, 0]"
                      >
                        {{ step.tooltip || step.label }}
                      </q-tooltip>
                    </q-item>
                  </template>

                  <div class="chronicle-actions-separator q-my-xs" />

                  <q-item
                    clickable
                    v-ripple
                    :aria-label="
                      computedState.isMiniRail.value ? $t('chronicle.saveAs') : undefined
                    "
                    @click="chronicleActions.saveAsObservation()"
                  >
                    <q-item-section avatar>
                      <q-icon name="mdi-content-duplicate" size="sm" />
                    </q-item-section>
                    <q-item-section>
                      {{ $t('chronicle.saveAs') }}
                      <q-tooltip v-if="!computedState.isMiniRail.value">
                        {{ $t('chronicle.saveAsTooltip') }}
                      </q-tooltip>
                    </q-item-section>
                    <q-tooltip
                      v-if="computedState.isMiniRail.value"
                      anchor="center right"
                      self="center left"
                      :offset="[8, 0]"
                    >
                      {{ $t('chronicle.saveAs') }}
                    </q-tooltip>
                  </q-item>

                  <q-item
                    clickable
                    v-ripple
                    data-testid="change-type"
                    :aria-label="
                      computedState.isMiniRail.value ? $t('chronicleTypes.change') : undefined
                    "
                    @click="requestChronicleTypeChange"
                  >
                    <q-item-section avatar>
                      <q-icon name="mdi-swap-horizontal" size="sm" />
                    </q-item-section>
                    <q-item-section>{{ $t('chronicleTypes.change') }}</q-item-section>
                    <q-tooltip
                      v-if="computedState.isMiniRail.value"
                      anchor="center right"
                      self="center left"
                      :offset="[8, 0]"
                    >
                      {{ $t('chronicleTypes.change') }}
                    </q-tooltip>
                  </q-item>

                  <q-item
                    clickable
                    v-ripple
                    :aria-label="
                      computedState.isMiniRail.value ? $t('chronicle.export') : undefined
                    "
                    @click="chronicleActions.exportObservation"
                  >
                    <q-item-section avatar>
                      <q-icon name="mdi-download" size="sm" />
                    </q-item-section>
                    <q-item-section>{{ $t('chronicle.export') }}</q-item-section>
                    <q-tooltip
                      v-if="computedState.isMiniRail.value"
                      anchor="center right"
                      self="center left"
                      :offset="[8, 0]"
                    >
                      {{ $t('chronicle.export') }}
                    </q-tooltip>
                  </q-item>

                  <q-item
                    v-if="cloudEnabled"
                    clickable
                    v-ripple
                    :aria-label="
                      computedState.isMiniRail.value
                        ? $t('cloud.uploadSection')
                        : undefined
                    "
                    @click="chronicleActions.uploadActiveChronicleToCloud"
                  >
                    <q-item-section avatar>
                      <q-icon name="mdi-cloud-upload-outline" size="sm" />
                    </q-item-section>
                    <q-item-section>{{ $t('cloud.uploadSection') }}</q-item-section>
                    <q-tooltip
                      v-if="computedState.isMiniRail.value"
                      anchor="center right"
                      self="center left"
                      :offset="[8, 0]"
                    >
                      {{ $t('cloud.uploadSection') }}
                    </q-tooltip>
                  </q-item>

                  <q-item
                    clickable
                    v-ripple
                    :aria-label="
                      computedState.isMiniRail.value ? $t('chronicle.merge') : undefined
                    "
                    @click="chronicleActions.mergeObservations"
                  >
                    <q-item-section avatar>
                      <q-icon name="merge_type" size="sm" />
                    </q-item-section>
                    <q-item-section>
                      {{ $t('chronicle.merge') }}
                      <q-tooltip v-if="!computedState.isMiniRail.value">
                        {{ $t('chronicle.mergeTooltip') }}
                      </q-tooltip>
                    </q-item-section>
                    <q-tooltip
                      v-if="computedState.isMiniRail.value"
                      anchor="center right"
                      self="center left"
                      :offset="[8, 0]"
                    >
                      {{ $t('chronicle.merge') }}
                    </q-tooltip>
                  </q-item>
                </q-list>
              </div>
            </div>
          </q-list>
        </q-scroll-area>
        <!-- Fenêtre basse : la suite du menu est sous le bord, autant le dire. -->
        <button
          v-if="navHidden > 8"
          type="button"
          class="drawer-nav-more"
          :aria-label="$t('drawer.moreBelow')"
          data-testid="drawer-nav-more"
          @click="scrollNav"
        >
          <q-icon name="mdi-chevron-down" size="20px" aria-hidden="true" />
          <span v-if="!computedState.isMiniRail.value">{{ $t('drawer.moreBelow') }}</span>
        </button>
        </div>

        <q-separator />

        <q-list dense class="q-py-sm col-auto">
          <q-item
            v-if="computedState.hasAutosaveRestore.value"
            clickable
            v-ripple
            :aria-label="
              computedState.isMiniRail.value ? $t('layout.menuAutosave') : undefined
            "
            @click="methods.restoreAutosave"
          >
            <q-item-section avatar>
              <q-icon name="mdi-backup-restore" size="sm" />
            </q-item-section>
            <q-item-section>{{ $t('layout.menuAutosave') }}</q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ $t('layout.menuAutosave') }}
            </q-tooltip>
          </q-item>
          <q-item
            clickable
            v-ripple
            :aria-label="computedState.isMiniRail.value ? $t('drawer.help') : undefined"
            @click="methods.openHelpDialog"
          >
            <q-item-section avatar>
              <q-icon name="help_outline" size="sm" />
            </q-item-section>
            <q-item-section>{{ $t('drawer.help') }}</q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ $t('drawer.help') }}
            </q-tooltip>
          </q-item>
        </q-list>

        <q-separator />

        <q-list dense class="col-auto user-bar-list q-py-sm">
          <q-item v-if="isWeb" clickable v-ripple :aria-label="$t('web.signOut')" @click="methods.logout">
            <q-item-section avatar><q-icon name="logout" size="sm" /></q-item-section>
            <q-item-section>{{ $t('web.signOut') }}</q-item-section>
            <q-tooltip v-if="computedState.isMiniRail.value">{{ $t('web.signOut') }}</q-tooltip>
          </q-item>
          <q-item
            clickable
            v-ripple
            class="user-bar-item"
            role="button"
            aria-haspopup="dialog"
            :aria-label="`${computedState.accountLabel.value}, ${$t('drawer.preferences')}`"
            data-testid="open-preferences"
            @click="methods.openPreferencesDialog"
          >
            <q-item-section avatar>
              <q-avatar
                size="28px"
                color="primary"
                text-color="white"
                icon="person"
              >
              </q-avatar>
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-weight-medium ellipsis">
                {{ computedState.accountLabel.value }}
                <q-tooltip anchor="top middle" self="bottom middle">
                  {{ computedState.accountLabel.value }}
                </q-tooltip>
              </q-item-label>
              <q-item-label
                v-if="computedState.accountCaption.value"
                caption
                class="ellipsis"
              >
                {{ computedState.accountCaption.value }}
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <div class="row items-center no-wrap q-gutter-xs">
                <q-icon
                  v-if="cloudEnabled"
                  :name="computedState.cloudIndicatorIcon.value"
                  size="20px"
                  color="accent"
                  :aria-label="computedState.cloudIndicatorLabel.value"
                  @click.stop="methods.handleCloudIndicatorClick"
                >
                  <q-tooltip anchor="top middle" self="bottom middle">
                    {{ computedState.cloudIndicatorLabel.value }}
                  </q-tooltip>
                </q-icon>
                <q-icon name="settings" size="18px">
                  <q-tooltip anchor="top middle" self="bottom middle">
                    {{ $t('drawer.preferences') }}
                  </q-tooltip>
                </q-icon>
              </div>
            </q-item-section>
            <q-tooltip
              v-if="computedState.isMiniRail.value"
              anchor="center right"
              self="center left"
              :offset="[8, 0]"
            >
              {{ computedState.accountLabel.value }}, {{ $t('drawer.preferences') }}
            </q-tooltip>
          </q-item>
        </q-list>
      </div>
    </div>
  </q-drawer>
</template>

<script lang="ts">
import { defineComponent, computed, inject, onMounted, ref, watch } from 'vue';
import { useQuasar, type QScrollArea } from 'quasar';
import { menu } from './menu';
import ProjectNavCard from 'src/pages/userspace/project/ProjectNavCard.vue';
import { editor, useProjects } from 'src/composables/use-projects';
import MobileNavigation from './MobileNavigation.vue';
import { compactWorkspace, useDrawer } from 'src/composables/use-drawer';
import { useRouter } from 'vue-router';
import { useObservation } from 'src/composables/use-observation';
import { useLeaveRecording } from 'src/composables/use-leave-recording';
import { requestChronicleTypeChange } from 'src/chronicle-types/type-change-request';
import { useChronicleType } from 'src/chronicle-types/use-chronicle-type';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';
import { createDialog } from '@lib-improba/utils/dialog.utils';
import { useI18n } from 'vue-i18n';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import { useChronicleNavigation, type ChronicleNavStep } from 'src/composables/use-chronicle-navigation';
import { useNotifications } from 'src/composables/use-notifications';
import { useAuth } from '@lib-improba/composables/use-auth';
import { useLicense } from 'src/composables/use-license';
import { cloudEnabled, isDesktopTest, isWeb } from 'src/platform/runtime';
import { takeMcpPreferencesReturn } from 'src/platform/mcp-preferences-return';
import { afterWebNotice } from 'src/platform/web-session';
import { useCloud } from 'src/composables/use-cloud';
import { getLicenseOwnerLabel } from 'src/utils/license-owner-label';
import Logo from '@lib-improba/components/layouts/Logo.vue';
import LicenseBadge from '@lib-improba/components/layouts/standard/toolbar/license/Index.vue';
import HelpDialog from '@pages/userspace/_components/HelpDialog.vue';
import PreferencesDialog from '@pages/userspace/_components/PreferencesDialog.vue';
import type { PreferencesNext } from '@pages/userspace/_components/preferences-next';
import ChangeLicenseDialog from '@pages/userspace/_components/ChangeLicenseDialog.vue';
import CloudDisconnectDialog from '@pages/userspace/home/_components/cloud/CloudDisconnectDialog.vue';
import CloseChronicleDialog from './CloseChronicleDialog.vue';

/** Same value as q-drawer breakpoint: rail toggle is desktop-only below this. */
const DRAWER_BREAKPOINT_PX = 500;

export default defineComponent({
  components: {
    ProjectNavCard,
    MobileNavigation,
    Logo,
    LicenseBadge,
    ChronicleTypeChip,
  },
  setup() {
    const drawer = useDrawer();
    const projects = useProjects();
    const quasar = useQuasar();
    const router = useRouter();
    const auth = useAuth(router);
    const license = useLicense();
    const { isStudentAccess, isProfessionalAccess } = license;
    const cloud = cloudEnabled ? useCloud() : null;
    const observation = useObservation();
    const { isRecording, leaveRecording } = useLeaveRecording();
    const chronicleType = useChronicleType();
    const { t, locale } = useI18n();
    const chronicleActions = useChronicleActions(projects.importProject);
    const chronicleNav = useChronicleNavigation();
    const notifications = useNotifications();
    const autosaveRestore = inject<(() => void | Promise<void>) | undefined>(
      'autosaveRestore'
    );

    /** Hauteur du menu encore cachée sous le bord. */
    const navHidden = ref(0);
    const navScroll = ref<QScrollArea | null>(null);
    const onNavScroll = (info: { verticalPosition: number; verticalSize: number; verticalContainerSize: number }) => {
      navHidden.value = info.verticalSize - info.verticalContainerSize - info.verticalPosition;
    };
    const scrollNav = () => {
      const position = navScroll.value?.getScrollPosition().top ?? 0;
      navScroll.value?.setScrollPosition('vertical', position + navHidden.value, 200);
    };

    const computedState = {
      menuList: computed(() => {
        void locale.value;
        return menu(router, t);
      }),
      chronicleDisplayName: computed(() => {
        const name = observation.sharedState.currentObservation?.name;
        if (!name) return '';
        return name.trim();
      }),
      chronicleNameNeedsTooltip: computed(() => {
        const name = observation.sharedState.currentObservation?.name?.trim();
        return (name?.length ?? 0) > 14;
      }),
      accountLabel: computed(() => {
        void locale.value;
        if (isWeb) {
          const user = auth.sharedState.user;
          return user?.fullname || [user?.firstname, user?.lastname].filter(Boolean).join(' ') || t('drawer.localAccount');
        }
        if (cloud?.sharedState.isAuthenticated && cloud.sharedState.currentEmail) {
          return cloud.sharedState.currentEmail;
        }
        return (
          getLicenseOwnerLabel(license.sharedState.license?.owner) ||
          t('drawer.localAccount')
        );
      }),
      accountCaption: computed(() => {
        void locale.value;
        if (isProfessionalAccess.value) {
          return t('licenseUi.accessProfessional');
        }
        if (isStudentAccess.value) {
          return t('licenseUi.accessStudent');
        }
        return '';
      }),
      hasAutosaveRestore: computed(
        () => process.env.MODE === 'electron' && Boolean(autosaveRestore),
      ),
      cloudIndicatorIcon: computed(() =>
        cloud?.sharedState.isAuthenticated
          ? 'mdi-cloud-outline'
          : 'mdi-cloud-off-outline',
      ),
      cloudIndicatorLabel: computed(() => {
        void locale.value;
        return cloud?.sharedState.isAuthenticated
          ? t('drawer.cloudConnected')
          : t('drawer.cloudDisconnected');
      }),
      isDesktopDrawer: computed(
        () => quasar.screen.width >= DRAWER_BREAKPOINT_PX,
      ),
      isMiniRail: computed(
        () => drawer.sharedState.mini && quasar.screen.width >= DRAWER_BREAKPOINT_PX,
      ),
    };

    watch(
      () => computedState.isDesktopDrawer.value,
      (isDesktop) => {
        if (!compactWorkspace.value && !isDesktop && drawer.sharedState.mini) {
          drawer.sharedState.mini = false;
        }
      },
    );

    onMounted(() => {
      void cloud?.methods.init();
      if (isWeb && takeMcpPreferencesReturn()) afterWebNotice(() => methods.showPreferences(true));
    });

    const methods = {
      toggleMini() {
        if (!computedState.isDesktopDrawer.value) {
          return;
        }
        drawer.sharedState.mini = !drawer.sharedState.mini;
      },
      handleCloudIndicatorClick(event: MouseEvent) {
        if (!cloud?.sharedState.isAuthenticated) {
          event.stopPropagation();
          chronicleActions.openCloud();
          return;
        }

        event.stopPropagation();
        createDialog({
          component: CloudDisconnectDialog,
        });
      },
      goToLicense: () => {
        if (isWeb || isDesktopTest) return;
        void router.push({ name: 'user_license' });
      },
      handleNavStep(step: ChronicleNavStep) {
        if (step.disabled) {
          if (step.tooltip) {
            if (step.key === 'graph') {
              notifications.methods.showGraphWarning();
            } else if (step.key === 'statistics') {
              notifications.methods.showStatsWarning();
            } else {
              notifications.methods.warning(step.tooltip);
            }
          }
        } else {
          chronicleNav.navigateTo(step);
        }
      },

      confirmCloseChronicle: async () => {
        const name = observation.sharedState.currentObservation?.name;
        if (!name) return;

        if (projects.inProject.value) return projects.back();
        // Pendant un enregistrement, une seule question : celle qui termine la séance.
        const confirmed = isRecording()
          ? await leaveRecording()
          : await createDialog({
            component: CloseChronicleDialog,
            componentProps: { chronicleName: name },
          });
        if (!confirmed) return;

        if (isWeb) {
          if (!await observation.methods.closeObservation()) return;
        } else {
          void observation.methods.closeObservation();
        }
        if (router.currentRoute.value.name !== 'user_home') {
          void router.push({ name: 'user_home' });
        }
      },

      openHelpDialog: () => {
        createDialog({
          component: HelpDialog,
          componentProps: {},
          persistent: true,
        });
      },

      openPreferencesDialog: () => methods.showPreferences(false),
      /** Ce qui quitte cette page attend que les préférences soient fermées. */
      showPreferences: async (mcpOpen: boolean) => {
        const next: PreferencesNext | false = await createDialog({
          component: PreferencesDialog,
          componentProps: { mcpOpen },
          persistent: true,
        });
        if (next === 'change-license') methods.changeLicense();
        if (next === 'logout') await methods.logout();
      },

      restoreAutosave: async () => {
        if (!autosaveRestore) {
          return;
        }

        const previousId = observation.sharedState.currentObservation?.id;
        try {
          await autosaveRestore();
          // Chronique restaurée : ouverte dans l'interface de son type, comme un fichier.
          if (observation.sharedState.currentObservation?.id !== previousId) await chronicleNav.openPreferredScreen();
        } catch (error) {
          console.error('Error in autosave restore:', error);
        }
      },

      changeLicense: () => {
        createDialog({
          component: ChangeLicenseDialog,
          componentProps: {},
          persistent: true,
        });
      },

      logout: async () => {
        if (!await leaveRecording()) return;
        if (isWeb && observation.sharedState.currentObservation) {
          const saved = await observation.methods.closeObservation();
          if (!saved) {
            quasar.dialog({
              title: t('web.signOut'),
              message: t('web.unsavedReadings'),
              cancel: { label: t('dialogs.cancel'), noCaps: true, flat: true },
              ok: { label: t('web.signOutAnyway'), noCaps: true, color: 'negative' },
            }).onOk(() => { void auth.methods.logout(); });
            return;
          }
        }
        await auth.methods.logout();
      },
    };

    return {
      editor,
      navHidden, navScroll, onNavScroll, scrollNav,
      chronicleType,
      requestChronicleTypeChange,
      compactWorkspace, cloudEnabled, isWeb, isDesktopTest,
      methods,
      computedState,
      drawer,
      observation,
      chronicleActions,
      chronicleNav,
      drawerBreakpointPx: DRAWER_BREAKPOINT_PX,
    };
  },
});
</script>

<style scoped lang="scss">
.active {
  color: var(--accent-text);
  font-weight: 600;
}

.chronicle-nav-block {
  margin: 4px 8px;
  padding: 4px 0;
  border-radius: 8px;
  overflow: hidden;
  /* accent-lowest lightens to white; mix keeps a readable peach on light and dark. */
  background: color-mix(in srgb, var(--accent) 14%, var(--secondary));
}

.chronicle-subitems {
  box-shadow: inset 3px 0 0 var(--accent);

  /* 8px + the card gutter: icons and labels line up with the entries above. */
  .q-item {
    padding-left: 8px;
  }
}

.drawer-nav-scroll {
  min-height: 0;
  min-width: 0;
  max-width: 100%;

  :deep(.q-scrollarea__content) {
    width: 100%;
    max-width: 100%;
  }
}

.drawer-nav-more {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 14px 8px 4px;
  border: 0;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--accent-text);
  background: linear-gradient(to bottom, transparent, var(--secondary) 55%);
  cursor: pointer;
}

.chronicle-header-item {
  /* 8px + the 8px card gutter = 16px, same as Mes chroniques above. */
  padding-left: 8px;
  padding-right: 4px;
}

.chronicle-actions-separator {
  border-bottom: 1px dashed var(--line);
}

.user-bar-list {
  min-width: 0;
  max-width: 100%;
}

.user-bar-item {
  min-width: 0;
}

.is-mini {
  .chronicle-nav-block {
    margin-left: 0;
    margin-right: 0;
    border-radius: 0;
  }

  .chronicle-subitems {
    box-shadow: none;
  }

  .chronicle-header-item {
    padding-left: 8px;
    padding-right: 8px;
  }

  :deep(.q-item) {
    min-width: 0;
    padding-left: 8px;
    padding-right: 8px;
    justify-content: center;
  }

  :deep(.q-item__section--avatar) {
    min-width: 0;
    padding-right: 0;
    justify-content: center;
  }

  :deep(.q-item__section:not(.q-item__section--avatar)) {
    display: none;
  }
}

</style>
