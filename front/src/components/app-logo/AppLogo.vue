<template>
  <span class="app-logo" :style="{ width: `${width}px` }">
    <img src="actograph_logo_med.jpeg" alt="ActoGraph" width="250" height="87" />
    <!--
      Habillage de saison, posé sur le palier de droite du tracé. Même repère que
      l'image (250 × 87). Décoratif : ignoré des lecteurs d'écran et de la souris.
    -->
    <svg v-if="decoration" viewBox="0 0 250 87" aria-hidden="true" :data-decoration="decoration">
      <g v-if="decoration === 'christmas'" transform="translate(201 16) rotate(10)">
        <path d="M-19 -5 C-17 -24 -3 -34 12 -30 C22 -28 27 -20 28 -11 C22 -17 17 -18 14 -15 L17 -5 Z" fill="#c62828" />
        <path d="M12 -30 C17 -25 17 -20 14 -15" fill="none" stroke="#8e1b1b" stroke-width="1.5" stroke-linecap="round" />
        <rect x="-23" y="-7" width="44" height="10" rx="5" fill="#fff" stroke="#b8c2cc" stroke-width="1.5" />
        <circle cx="29" cy="-8" r="6" fill="#fff" stroke="#b8c2cc" stroke-width="1.5" />
      </g>
      <g v-else-if="decoration === 'new-year'" transform="translate(0 5)" fill="none" stroke-width="3.5" stroke-linecap="round">
        <path d="M201 -20v8M201 4v8M185 -4h8M209 -4h8M190 -15l5 5M207 2l5 5M190 7l5 -5M207 -10l5 -5" stroke="#d99a00" />
        <path d="M232 8v5M232 21v5M223 17h5M236 17h5" stroke="#e36c0a" />
        <path d="M168 -6v4M168 4v4M161 1h4M171 1h4" stroke="#64748b" />
      </g>
      <g v-else-if="decoration === 'easter'" stroke-width="1.5">
        <g transform="translate(192 2) rotate(-10)">
          <ellipse rx="11.5" ry="15" fill="#5aa9d6" stroke="#2f7ba6" />
          <path d="M-11 -2l5.500 4 5.500 -4 5.500 4 5.500 -4" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" />
        </g>
        <g transform="translate(214 5) rotate(12)">
          <ellipse rx="9.500" ry="12" fill="#f2b632" stroke="#b8860b" />
          <circle cx="-3" cy="-4" r="2" fill="#fff" stroke="none" />
          <circle cx="4" cy="0" r="2" fill="#fff" stroke="none" />
          <circle cx="-3" cy="5" r="2" fill="#fff" stroke="none" />
        </g>
      </g>
      <g v-else transform="translate(201 2)">
        <path d="M-1 -12 C-1 -18 2 -20 6 -20" fill="none" stroke="#4d7c0f" stroke-width="4" stroke-linecap="round" />
        <ellipse cx="-9" rx="10" ry="13" fill="#ea7317" />
        <ellipse cx="9" rx="10" ry="13" fill="#ea7317" />
        <ellipse rx="9" ry="14" fill="#f58a2c" />
        <path d="M-9 -3l4 -5 4 5zM2 -3l4 -5 4 5zM-10 3c5 7 15 7 20 0z" fill="#4a2206" />
      </g>
    </svg>
  </span>
</template>

<script lang="ts">
/** Logo de l'application, habillé d'un petit détail à certaines périodes de l'année. */
import { defineComponent } from 'vue';
import { seasonalDecoration } from 'src/utils/seasonal-decoration';

export default defineComponent({
  name: 'AppLogo',
  props: {
    /** Largeur affichée, en pixels. */
    width: { type: Number, default: 96 },
  },
  setup() {
    return { decoration: seasonalDecoration(new Date()) };
  },
});
</script>

<style scoped lang="scss">
.app-logo {
  position: relative;
  display: inline-block;
  flex: none;
  line-height: 0;

  img {
    width: 100%;
    height: auto;
    // L'image a un fond blanc : coins adoucis, visibles en thème sombre.
    border-radius: 4px;
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
}
</style>
