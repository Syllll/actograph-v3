<template>
  <DPage>
    <div class="home-workspace fit column no-wrap relative-position" :class="{ 'web-home': isWeb }">
      <div
        v-if="observation.sharedState.loading"
        class="loading-overlay column items-center justify-center"
      >
        <q-spinner-dots size="48px" color="primary" />
        <div class="text-body2 text-grey-7 q-mt-md">
          {{ $t('homePage.loadingChronicle') }}
        </div>
      </div>

      <template v-if="project && !hasCurrentObservation">
        <div class="col-auto q-pa-xs">
          <div class="box"><HomeTitle :title="$t('projects.opened')" /><ActiveProject /></div>
        </div>
      </template>
      <!-- ===== Layout A: No chronicle loaded ===== -->
      <template v-if="!hasCurrentObservation">
        <div v-if="!project" class="col-auto q-pa-xs">
          <WelcomeHero
            :is-cloud-authenticated="cloud?.sharedState.isAuthenticated"
            @create="chronicleActions.createObservation"
            @import="chronicleActions.importObservation"
            @cloud="chronicleActions.openCloud"
            @load-example="chronicleActions.loadExample"
          />
        </div>

        <div class="home-panels col row">
          <div class="col-7 column q-pa-xs">
            <div class="box col column">
              <HomeTitle class="col-auto" :title="$t('homePage.yourChronicles')" />
              <MyObservations class="col" />
            </div>
          </div>
          <div class="col-5 column q-pa-xs">
            <div class="box col column">
              <HomeTitle class="col-auto" :title="$t('homePage.helpCenter')" />
              <FirstSteps class="col" @load-named-example="chronicleActions.loadNamedExample" />
            </div>
          </div>
        </div>
      </template>

      <!-- ===== Layout B: Chronicle loaded ===== -->
      <template v-else>
        <div class="col-auto q-pa-xs">
          <div class="box">
            <HomeTitle :title="$t('homePage.activeChronicle')" />
            <ActiveChronicle />
          </div>
        </div>

        <div class="home-panels col row">
          <div class="col-12 col-md-7 column q-pa-xs">
            <div class="box col column">
              <HomeTitle class="col-auto" :title="$t('homePage.yourChronicles')" />
              <MyObservations class="col" />
            </div>
          </div>
          <div class="col-12 col-md-5 column q-pa-xs">
            <div class="box col column">
              <HomeTitle class="col-auto" :title="$t('homePage.helpCenter')" />
              <FirstSteps class="col" @load-named-example="chronicleActions.loadNamedExample" />
            </div>
          </div>
        </div>
      </template>
    </div>
  </DPage>
</template>

<script lang="ts">
import { defineComponent, computed, onMounted } from 'vue';
import ActiveProject from 'src/pages/userspace/project/ActiveProject.vue';
import { useProjects } from 'src/composables/use-projects';
import { current as project } from 'src/composables/use-projects/data';
import HomeTitle from './_components/Title.vue';
import MyObservations from './_components/my-observations/Index.vue';
import FirstSteps from './_components/first-steps/Index.vue';
import ActiveChronicle from './_components/active-chronicle/Index.vue';
import WelcomeHero from './_components/welcome-hero/Index.vue';
import { useObservation } from 'src/composables/use-observation';
import { cloudEnabled, isWeb } from 'src/platform/runtime';
import { useCloud } from 'src/composables/use-cloud';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';

export default defineComponent({
  components: {
    ActiveProject,
    HomeTitle,
    MyObservations,
    FirstSteps,
    ActiveChronicle,
    WelcomeHero,
  },
  setup() {
    const observation = useObservation();
    const cloud = cloudEnabled ? useCloud() : null;
    const chronicleActions = useChronicleActions(useProjects().importProject);

    onMounted(async () => {
      await cloud?.methods.init();
    });

    const hasCurrentObservation = computed(() => !!observation.sharedState.currentObservation);

    return {
      project,
      observation,
      isWeb,
      cloud,
      hasCurrentObservation,
      chronicleActions,
    };
  },
});
</script>

<style lang="scss" scoped>
// Avec les 4 px de chaque panneau, la marge gauche commune aux pages.
.home-workspace {
  padding: 4px 12px;
}
.home-panels {
  min-height: 0;
}
.web-home {
  overflow-wrap: anywhere;
}

@media (min-width: 1024px) {
  .web-home .home-panels {
    min-height: 250px;
  }
  .web-home .box > h2 {
    margin: 0 0 12px;
    font-size: 20px;
    line-height: 1.4;
  }
}

.loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: color-mix(in srgb, var(--page) 75%, transparent);
  z-index: 100;
  pointer-events: none;
}

.box {
  padding: 1rem;
  border-radius: 0.5rem;
  border: 1px solid var(--line);
  background: var(--surface);
}
</style>
