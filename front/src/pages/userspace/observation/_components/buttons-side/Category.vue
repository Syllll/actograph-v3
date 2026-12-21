<template>
  <q-card
    class="category-container"
    :class="{ 'is-dragging': state.isDragging, 'is-resizing': state.isResizing }"
    :data-category-id="category.id"
  >
    <q-card-section class="category-header">
      <div class="category-title">
        <q-btn
          flat
          dense
          round
          icon="drag_indicator"
          class="drag-handle"
          @mousedown="methods.handleDragStart"
          @touchstart.prevent="methods.handleDragStart"
        />
        <div class="q-ml-sm">
          <div v-if="groupName" class="category-group text-caption" data-test="category-group">{{ groupName }}</div>
          <div class="text-subtitle1">{{ category.name }}</div>
        </div>
      </div>
      <div v-if="category.description" class="category-description text-caption q-mt-xs">
        {{ category.description }}
      </div>
    </q-card-section>

    <q-card-section class="category-content">
      <div v-if="computedState.isContinuous.value" class="buttons-container row q-gutter-x-sm q-gutter-y-sm">
        <SwitchButton
          v-for="observable in computedState.stateObservables.value"
          :key="observable.id"
          :observable="observable"
          :active="computedState.activeObservableId.value === observable.id"
          :disabled="isContinuousDisabled"
          @click="methods.handleSwitchClick(observable)"
        />
        <!-- Fin explicite : bouton distinct qui termine l'état en cours. -->
        <q-btn
          v-if="computedState.endObservable.value"
          outline
          no-caps
          dense
          icon="mdi-flag-checkered"
          class="state-end-button"
          data-test="state-end-button"
          :color="computedState.activeObservableId.value === computedState.endObservable.value.id ? 'accent' : 'grey-8'"
          :label="$t('protocolUi.stateEnd.endLabel')"
          :disable="isContinuousDisabled"
          @click="methods.handleSwitchClick(computedState.endObservable.value)"
        >
          <q-tooltip>{{ vt('protocolUi.stateEnd.endTooltip', { category: category.name }) }}</q-tooltip>
        </q-btn>
      </div>

      <div v-else class="buttons-container row q-gutter-x-sm q-gutter-y-sm">
        <PressButton
          v-for="observable in computedState.stateObservables.value"
          :key="observable.id"
          :observable="observable"
          :disabled="isDiscreteDisabled"
          @click="methods.handlePressClick(observable)"
        />
      </div>
    </q-card-section>

    <!-- Poignée de redimensionnement (bas-droite), à la v1 / mobile.
         Largeur uniquement ; la hauteur reflow selon le contenu. -->
    <div
      class="resize-handle"
      :title="$t('observation.resizeCategoryTooltip')"
      @mousedown.stop.prevent="methods.handleResizeStart"
    >
      <q-icon name="mdi-resize-bottom-right" class="resize-handle-icon" />
    </div>
  </q-card>
</template>

<script lang="ts">
import { defineComponent, computed, PropType, reactive, onBeforeUnmount } from 'vue';
import { ProtocolItem, ProtocolItemActionEnum } from '@services/observations/protocol.service';
import { getStateEndObservable, hasExplicitStateEnd, isStateEndObservable } from '@actograph/core';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import SwitchButton from './SwitchButton.vue';
import PressButton from './PressButton.vue';

export default defineComponent({
  name: 'CategoryComponent',

  components: {
    SwitchButton,
    PressButton
  },

  props: {
    category: {
      type: Object as PropType<ProtocolItem>,
      required: true
    },
    activeObservableIdByCategoryId: {
      type: Object as PropType<Record<string, string>>,
      default: () => ({})
    },
    position: {
      type: Object as PropType<{ x: number, y: number }>,
      default: () => ({ x: 0, y: 0 })
    },
    width: {
      type: Number,
      default: 0
    },
    isContinuousDisabled: {
      type: Boolean,
      default: false
    },
    isDiscreteDisabled: {
      type: Boolean,
      default: false
    },
    /** Groupe de la catégorie, affiché au-dessus de son nom (null : sans groupe). */
    groupName: {
      type: String as PropType<string | null>,
      default: null
    }
  },

  emits: ['switchClick', 'pressClick', 'move', 'dragStart', 'dragEnd', 'resize', 'resizeEnd'],

  setup(props, { emit }) {
    const { vt } = useChronicleVocabulary();
    const state = reactive({
      isDragging: false,
      isResizing: false,
      dragStartPos: { x: 0, y: 0 },
      dragOffset: { x: 0, y: 0 },
      initialPosition: { x: 0, y: 0 },
      resizeStartX: 0,
      resizeStartWidth: 0,
      // Indique qu'au moins un mousemove a eu lieu pendant le resize : évite de
      // persister (backend) sur un simple clic sans glissement de la poignée.
      resizeMoved: false
    });

    const computedState = {
      isContinuous: computed(() => {
        return props.category.action === ProtocolItemActionEnum.Continuous;
      }),
      activeObservableId: computed(() => {
        return props.activeObservableIdByCategoryId[props.category.id] || null;
      }),
      /** Observables saisissables : sans l'observable réservé de fin d'état. */
      stateObservables: computed(() =>
        (props.category.children ?? []).filter((child) => !isStateEndObservable(child))),
      /** Observable de fin, seulement si la fin explicite est active (catégorie continue). */
      endObservable: computed(() => {
        if (!hasExplicitStateEnd(props.category)) return null;
        return getStateEndObservable(props.category as ProtocolItem & { meta?: Record<string, unknown> });
      }),
    };

    const methods = {
      handleSwitchClick: (observable: ProtocolItem) => {
        emit('switchClick', {
          categoryId: props.category.id,
          observableId: observable.id
        });
      },
      handlePressClick: (observable: ProtocolItem) => {
        emit('pressClick', {
          categoryId: props.category.id,
          observableId: observable.id
        });
      },
      /**
       * Gère le mouvement de la souris/touch pendant le drag d'une catégorie.
       * 
       * Cette fonction calcule la nouvelle position de la catégorie en fonction du mouvement
       * de la souris/touch et applique des contraintes pour empêcher la catégorie de sortir
       * des limites du conteneur.
       * 
       * IMPORTANT : Les catégories ont des hauteurs variables selon le nombre d'observables
       * qu'elles contiennent. Cette fonction utilise les dimensions réelles de chaque carte
       * depuis le DOM plutôt que des valeurs fixes pour garantir un comportement correct.
       * 
       * @param event - Événement de souris ou touch
       */
      handleDragMove: (event: MouseEvent | TouchEvent) => {
        if (!state.isDragging) return;

        // Empêcher le comportement par défaut (scroll, sélection de texte, etc.)
        if ((event as Event).cancelable) {
          (event as Event).preventDefault();
        }

        // Récupérer l'élément DOM de la catégorie en cours de drag
        // On utilise closest() pour trouver le conteneur même si le clic est sur un enfant
        const categoryElement = (event.target as HTMLElement).closest('.category-container') as HTMLElement;
        if (!categoryElement) return;

        // Récupérer le conteneur parent qui contient toutes les catégories.
        // IMPORTANT : on résout le conteneur depuis l'élément dragué (closest) plutôt
        // qu'avec un document.querySelector global. En mode "Observation in situ", deux
        // instances de buttons-side coexistent dans le DOM (branches vidéo et in situ,
        // rendues via v-show) : un querySelector global tomberait sur la branche vidéo
        // cachée (display: none, largeur 0) et clampait toute position horizontale à 0.
        const container = categoryElement.closest('.categories-wrapper') as HTMLElement;
        if (!container) return;

        // Obtenir les dimensions et la position du conteneur dans la fenêtre
        const containerRect = container.getBoundingClientRect();
        
        // Récupérer les styles calculés pour obtenir le padding réel du conteneur
        // Le padding doit être soustrait car les positions sont calculées relativement
        // à la zone de contenu (sans le padding)
        const containerStyles = window.getComputedStyle(container);
        const paddingTop = parseFloat(containerStyles.paddingTop) || 0;
        const paddingBottom = parseFloat(containerStyles.paddingBottom) || 0;

        // Récupérer la position actuelle de la souris/touch
        let currentX: number, currentY: number;
        if ('touches' in event) {
          currentX = event.touches[0].clientX;
          currentY = event.touches[0].clientY;
        } else {
          currentX = (event as MouseEvent).clientX;
          currentY = (event as MouseEvent).clientY;
        }

        // Calculer le déplacement depuis la position initiale du clic/touch
        // Cette différence représente le mouvement de la souris/touch depuis le début du drag
        const mouseOffsetX = currentX - state.dragStartPos.x;
        const mouseOffsetY = currentY - state.dragStartPos.y;

        // Calculer la nouvelle position en ajoutant le déplacement à la position initiale
        // state.initialPosition est déjà relative à la zone de contenu (sans padding)
        let newX = state.initialPosition.x + mouseOffsetX;
        let newY = state.initialPosition.y + mouseOffsetY;

        // Obtenir les dimensions RÉELLES de la catégorie depuis le DOM
        // IMPORTANT : La hauteur varie selon le nombre d'observables dans la catégorie
        // On ne peut pas utiliser une valeur fixe car certaines catégories peuvent être
        // beaucoup plus hautes que d'autres (ex: 10 observables vs 2 observables)
        const categoryRect = categoryElement.getBoundingClientRect();
        const cardHeight = categoryRect.height; // Hauteur réelle variable
        const cardWidth = categoryRect.width; // Largeur réelle

        // Padding-box width: absolute `left` is relative to this edge, not the
        // content box. Subtracting padding here let the card's left edge sit
        // near the right border while the rest of the card painted outside.
        const boxWidth = container.clientWidth;
        const margin = 20;

        // Calculer la hauteur totale du contenu basée sur toutes les catégories
        // On parcourt toutes les catégories pour trouver celle qui est le plus bas
        // et on calcule la hauteur totale nécessaire pour afficher toutes les catégories
        const allCategoryElements = container.querySelectorAll('.category-container');
        let maxCategoryBottom = 0; // Position Y la plus basse (Y + hauteur)
        
        allCategoryElements.forEach((el) => {
          const elRect = el.getBoundingClientRect();
          // Calculer la position Y relative au conteneur (sans padding)
          const relativeY = elRect.top - containerRect.top - paddingTop;
          const elHeight = elRect.height; // Hauteur réelle de cette catégorie
          const bottom = relativeY + elHeight; // Position du bas de la catégorie
          
          // Garder la position la plus basse
          if (bottom > maxCategoryBottom) {
            maxCategoryBottom = bottom;
          }
        });
        
        // Calculer la hauteur minimale du contenu nécessaire
        // On prend le maximum entre :
        // 1. La hauteur calculée basée sur toutes les catégories existantes
        // 2. La hauteur de scroll actuelle (si le conteneur a déjà été agrandi)
        // 3. La position où on essaie de déplacer la catégorie (pour permettre l'expansion)
        // Cela garantit que le conteneur sera toujours assez grand pour afficher toutes les catégories
        const calculatedContentHeight = Math.max(
          maxCategoryBottom + margin,
          container.scrollHeight - paddingTop - paddingBottom,
          newY + cardHeight + margin
        );

        // Keep the whole card inside the plateau (left edge + width).
        const maxX = Math.max(0, boxWidth - cardWidth);
        if (newX < 0) newX = 0;
        if (newX > maxX) newX = maxX;
        
        // Contraintes verticales
        // - On empêche le mouvement vers le haut au-delà de 0 (pas de position négative)
        // - On permet le mouvement vers le bas librement : le conteneur s'agrandira
        //   automatiquement via updateWrapperHeight() dans le composant parent
        // Cette approche permet de faire glisser les catégories vers le bas sans limite,
        // et le conteneur s'adapte dynamiquement à la nouvelle position
        if (newY < 0) newY = 0;
        // Pas de contrainte vers le bas : updateWrapperHeight() gérera l'expansion du conteneur

        // Émettre l'événement avec la nouvelle position calculée
        // Le composant parent mettra à jour state.categoryPositions et appellera
        // updateWrapperHeight() pour ajuster la hauteur du conteneur
        emit('move', {
          categoryId: props.category.id,
          position: { x: newX, y: newY }
        });
      },
      /**
       * Gère la fin du drag d'une catégorie.
       * 
       * Cette fonction est appelée quand l'utilisateur relâche la souris/touch après avoir
       * déplacé une catégorie. Elle nettoie l'état du drag et retire les écouteurs d'événements
       * globaux pour éviter les fuites mémoire et les comportements indésirables.
       * 
       * Après cette fonction, le composant parent aura déjà mis à jour state.categoryPositions
       * avec la nouvelle position via l'événement 'move' émis dans handleDragMove, et aura
       * appelé updateWrapperHeight() pour ajuster la hauteur du conteneur si nécessaire.
       */
      handleDragEnd: () => {
        // Marquer que le drag est terminé
        state.isDragging = false;

        // Notifier le composant parent que le drag est terminé
        // Cela permet au parent de réactiver certaines fonctionnalités ou de mettre à jour l'UI
        emit('dragEnd', props.category.id);

        // Retirer tous les écouteurs d'événements globaux pour éviter les fuites mémoire
        // et empêcher handleDragMove d'être appelé après la fin du drag
        // IMPORTANT : Il faut utiliser exactement la même référence de fonction que lors
        // de l'ajout, d'où l'utilisation de methods.handleDragMove et methods.handleDragEnd
        document.removeEventListener('mousemove', methods.handleDragMove);
        document.removeEventListener('touchmove', methods.handleDragMove as unknown as EventListener);
        document.removeEventListener('mouseup', methods.handleDragEnd);
        document.removeEventListener('touchend', methods.handleDragEnd as unknown as EventListener);
      },

      // --- Redimensionnement (poignée bas-droite) ---

      handleResizeMove: (event: MouseEvent) => {
        if (!state.isResizing) return;
        if ((event as Event).cancelable) {
          (event as Event).preventDefault();
        }
        const deltaX = (event as MouseEvent).clientX - state.resizeStartX;
        const newWidth = state.resizeStartWidth + deltaX;
        state.resizeMoved = true;
        emit('resize', {
          categoryId: props.category.id,
          width: Math.round(newWidth),
        });
      },
      handleResizeEnd: () => {
        if (!state.isResizing) return;
        state.isResizing = false;
        // On ne signale la fin (et donc la persistance côté parent) que si un
        // redimensionnement a réellement eu lieu, pas sur un simple clic.
        if (state.resizeMoved) {
          emit('resizeEnd', props.category.id);
        }
        state.resizeMoved = false;
        document.removeEventListener('mousemove', methods.handleResizeMove);
        document.removeEventListener('mouseup', methods.handleResizeEnd);
      },
      /**
       * Début du redimensionnement : on enregistre la position X initiale du
       * curseur et la largeur de départ (préférence : props.width transmis par
       * le parent, fallback sur la largeur réelle mesurée dans le DOM).
       */
      handleResizeStart: (event: MouseEvent) => {
        state.isResizing = true;
        state.resizeMoved = false;
        state.resizeStartX = event.clientX;
        if (props.width && props.width > 0) {
          state.resizeStartWidth = props.width;
        } else {
          const el = (event.target as HTMLElement).closest('.category-container') as HTMLElement;
          state.resizeStartWidth = el ? el.getBoundingClientRect().width : 220;
        }
        document.addEventListener('mousemove', methods.handleResizeMove);
        document.addEventListener('mouseup', methods.handleResizeEnd);
      },
      /**
       * Gère le début du drag d'une catégorie.
       * 
       * Cette fonction est appelée quand l'utilisateur commence à faire glisser une catégorie
       * (clic/touch maintenu + mouvement). Elle initialise l'état du drag et enregistre :
       * 1. La position initiale de la catégorie (depuis props.position)
       * 2. La position initiale de la souris/touch (pour calculer le déplacement)
       * 3. Les écouteurs d'événements globaux pour suivre le mouvement
       * 
       * IMPORTANT : props.position est déjà calculée relativement à la zone de contenu
       * du conteneur (sans le padding), ce qui correspond exactement à la façon dont les
       * positions sont stockées dans state.categoryPositions du composant parent.
       * On utilise directement cette valeur pour éviter de recalculer depuis le DOM,
       * ce qui pourrait introduire des erreurs d'offset dues au padding ou aux transformations CSS.
       * 
       * @param event - Événement de souris ou touch qui déclenche le drag
       */
      handleDragStart: (event: MouseEvent | TouchEvent) => {
        // Marquer que le drag est en cours
        // Cette variable est utilisée dans handleDragMove pour vérifier si le drag est actif
        state.isDragging = true;

        // Notifier le composant parent que le drag a commencé
        // Cela permet au parent de désactiver temporairement certaines fonctionnalités
        // ou de mettre à jour l'UI (ex: changer le curseur, désactiver d'autres interactions)
        emit('dragStart', props.category.id);

        // Utiliser directement props.position car elle est déjà calculée correctement
        // relativement à la zone de contenu (sans padding)
        // Cette position correspond exactement à state.categoryPositions[categoryId]
        // dans le composant parent, donc pas besoin de recalculer depuis le DOM
        // On fait une copie pour éviter les mutations accidentelles
        state.initialPosition = { ...props.position };

        // Enregistrer la position initiale de la souris/touch dans la fenêtre
        // Cette position sera utilisée dans handleDragMove pour calculer le déplacement
        // en soustrayant cette position initiale de la position actuelle
        if ('touches' in event) {
          state.dragStartPos = {
            x: event.touches[0].clientX,
            y: event.touches[0].clientY
          };
        } else {
          state.dragStartPos = {
            x: (event as MouseEvent).clientX,
            y: (event as MouseEvent).clientY
          };
        }

        // Réinitialiser le dragOffset (non utilisé actuellement mais conservé pour compatibilité)
        state.dragOffset = { x: 0, y: 0 };

        // Enregistrer les écouteurs d'événements globaux sur le document
        // On utilise le document plutôt que l'élément pour capturer le mouvement
        // même si la souris/touch sort de la catégorie pendant le drag
        // passive: false permet de prévenir le comportement par défaut (scroll) dans handleDragMove
        document.addEventListener('mousemove', methods.handleDragMove);
        document.addEventListener('touchmove', methods.handleDragMove as unknown as EventListener, { passive: false });
        document.addEventListener('mouseup', methods.handleDragEnd);
        document.addEventListener('touchend', methods.handleDragEnd as unknown as EventListener);
      }
    };

    // Cleanup des event listeners si le composant est détruit pendant un drag/resize
    onBeforeUnmount(() => {
      if (state.isDragging) {
        document.removeEventListener('mousemove', methods.handleDragMove);
        document.removeEventListener('touchmove', methods.handleDragMove as unknown as EventListener);
        document.removeEventListener('mouseup', methods.handleDragEnd);
        document.removeEventListener('touchend', methods.handleDragEnd as unknown as EventListener);
      }
      if (state.isResizing) {
        document.removeEventListener('mousemove', methods.handleResizeMove);
        document.removeEventListener('mouseup', methods.handleResizeEnd);
      }
    });

    return {
      vt,
      state,
      computedState,
      methods
    };
  }
});
</script>

<style scoped>
.category-group {
  color: var(--q-grey-7, #616161);
  font-style: italic;
  line-height: 1.1;
}
.category-container {
  width: 100%;
  border-radius: 8px;
  transition: box-shadow 0.3s ease, transform 0.2s ease;
  position: relative;
  background-color: #f9f9f9;
  margin-bottom: 16px;
}

/* Thème sombre : carte plus claire que le fond du panneau (var(--secondary-high)),
   pour un effet de relief, au lieu du gris clair fixe qui restait blanc quel que soit le thème */
.body--dark .category-container {
  background-color: var(--secondary-high);
}

.category-container:hover {
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.08);
}

.category-container.is-dragging {
  opacity: 0.8;
  transform: scale(1.02);
  cursor: grabbing;
  z-index: 100;
}

.category-container.is-resizing {
  user-select: none;
}

/* Poignée de redimensionnement bas-droite (largeur). Inspirée de la v1
   (triangle bas-droit) et de la v3 mobile (mdi-resize-bottom-right).
   Invisible et inactive au repos (pointer-events: none) pour ne pas
   intercepter le clic du bouton situé en bas à droite ; apparaît et
   s'active au survol de la carte. */
.resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  cursor: nwse-resize;
  color: var(--grey-7, #616161);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease, color 0.2s ease;
  padding: 2px;
  box-sizing: border-box;
}

/* Zone de saisie élargie sans alourdir le visuel (reste dans les limites
   de la carte pour éviter le clipping si q-card a overflow:hidden). */
.resize-handle::before {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  width: 26px;
  height: 26px;
}

.category-container:hover .resize-handle {
  opacity: 0.45;
  pointer-events: auto;
}

.resize-handle:hover,
.category-container.is-resizing .resize-handle {
  opacity: 1;
  color: var(--accent, #f97316);
}

/* Icône de la poignée : scale avec --ui-scale (défaut 18px = taille native). */
.resize-handle-icon {
  font-size: calc(18px * var(--ui-scale, 1));
}

.body--dark .resize-handle {
  color: rgba(255, 255, 255, 0.55);
}

.category-header {
  padding: calc(16px * var(--ui-scale, 1));
  padding-bottom: calc(8px * var(--ui-scale, 1));
  border-bottom: 1px solid #eaeaea;
}

.body--dark .category-header {
  border-bottom-color: rgba(255, 255, 255, 0.12);
}

.category-title {
  display: flex;
  align-items: center;
  font-weight: 500;
  /* Scale du titre avec --ui-scale (posé par le dashboard sur .categories-wrapper).
     On cible le .text-subtitle1 interne pour ne pas casser l'héritage Quasar. */
}

.category-title .text-subtitle1 {
  font-size: calc(1rem * var(--ui-scale, 1));
}

.category-description {
  color: #666;
  font-size: calc(12px * var(--ui-scale, 1));
}

.body--dark .category-description {
  /* 0.75 et non 0.6 : sur le fond de carte var(--secondary-high) (#445a78),
     0.6 ne donne qu'un contraste ~3.7:1 (sous le seuil de lisibilité 4.5:1) */
  color: rgba(255, 255, 255, 0.75);
}

.category-content {
  padding: calc(16px * var(--ui-scale, 1));
  padding-top: calc(12px * var(--ui-scale, 1));
}

.drag-handle {
  cursor: grab;
  /* Scale du bouton drag avec --ui-scale. q-btn dense suit font-size
     (min-height 2em, padding em). À scale=1 = taille native. */
  font-size: calc(14px * var(--ui-scale, 1));
}

.buttons-container {
  display: flex;
  flex-wrap: wrap;
  /* flex-direction laissé à la classe Quasar (row) : les observables se
     disposent en ligne et passent à la ligne quand la catégorie est étroite,
     et s'alignent sur plusieurs colonnes quand on l'élargit. */
}
</style> 