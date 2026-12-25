<template>
  <!-- 
    Conteneur principal du graphique d'activité.
    Utilise la classe "fit" pour occuper tout l'espace disponible.
  -->
  <div class="fit column no-wrap graph-shell">
    <graph-toolbar :settings="settings" />
    <graph-tool-strip />
    <graph-core :settings="settings" />
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useGraphCustomization } from '../graph-customization-drawer/use-graph-customization';
import { useGraphSettings } from './use-graph-settings';
import GraphToolStrip from 'src/components/graph-tools/GraphToolStrip.vue';
import GraphToolbar from './GraphToolbar.vue';
import GraphCore from './GraphCore.vue';

/**
 * Composant principal du graphique d'activité.
 * 
 * Ce composant affiche un graphique temporel des données d'observation en utilisant PixiJS.
 * Le graphique visualise :
 * - Les observables du protocole sur l'axe Y (vertical)
 * - Le temps sur l'axe X (horizontal)
 * - Les readings comme des segments ou marqueurs sur le graphique
 * 
 * Barre d'outils (GraphToolbar) et cœur (GraphCore : canevas, réglette,
 * clic, bandeaux) partagent les mêmes réglages (`useGraphSettings`). Le cœur
 * délègue toute la logique de rendu au composable use-graph qui gère
 * l'initialisation et le cycle de vie de l'application PixiJS.
 */
export default defineComponent({
  components: {
    GraphToolStrip,
    GraphToolbar,
    GraphCore,
  },
  props: {
    drawerWidthPx: {
      type: Number,
      default: 0,
    },
    showDrawer: {
      type: Boolean,
      default: false,
    },
  },
  setup(props) {
    const settings = useGraphSettings();

    // Initialisation du composable de personnalisation du graphe
    const customization = useGraphCustomization();

    return {
      ...settings,
      settings,
      customization,
      props,
    };
  },
});
</script>

<style scoped lang="scss">
.graph-shell {
  min-height: 0;
  min-width: 0;
}
</style>
