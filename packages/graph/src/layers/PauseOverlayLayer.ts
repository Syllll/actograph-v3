import { Application, Container } from 'pixi.js';
import type { IPeriod } from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { LayerId } from '../engine/types';
import { BaseLayer } from './Layer';
import { BaseGraphic } from '../lib/base-graphic';
import {
  computePauseOverlayRects,
  DEFAULT_PAUSE_OVERLAY_STYLE,
} from '../utils/pause-overlay.utils';
import { safeRect } from '../utils/safe-graphics.utils';

/**
 * Bandes grises pleine hauteur du temps non observé. Sert deux fois : les pauses,
 * par-dessus les tracés qui les traversent, et le temps entre deux séances, sous
 * toutes les autres couches (rien n'y est tracé, un relevé isolé reste visible).
 */
export class PauseOverlayLayer extends BaseLayer {
  readonly container: Container;
  private displayGraphic: BaseGraphic;
  private paintGraphic: BaseGraphic;

  constructor(
    app: Application,
    id: LayerId = 'pause',
    private readonly getPeriods: (ctx: GraphContext) => readonly IPeriod[] = (ctx) => ctx.pausePeriods,
  ) {
    super(id);
    this.container = new Container();
    this.displayGraphic = new BaseGraphic(app);
    this.paintGraphic = new BaseGraphic(app);
    this.displayGraphic.eventMode = 'none';
    this.paintGraphic.eventMode = 'none';
    this.paintGraphic.visible = false;
    this.container.addChild(this.displayGraphic);
    this.container.addChild(this.paintGraphic);
  }

  prepare(ctx: GraphContext, _options?: import('../engine/types').LayerPrepareOptions): void {
    const bounds = ctx.getAxisBounds();
    if (!bounds) {
      return;
    }

    const { bottomLeft, topRight } = bounds;
    this.paintGraphic.clear();
    // Plage visible active : bandes bornées à la plage (sinon à l'axe entier).
    const visibleX = ctx.getVisibleXBounds();

    const rects = computePauseOverlayRects(
      [...this.getPeriods(ctx)],
      {
        leftX: visibleX?.left ?? bottomLeft.x,
        rightX: visibleX?.right ?? topRight.x,
        topY: topRight.y,
        bottomY: bottomLeft.y,
      },
      (date) => ctx.getDateTimePos(date),
      ctx.graphRenderOptions,
    );

    for (const rect of rects) {
      safeRect(
        this.paintGraphic,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        {
          fill: {
            color: DEFAULT_PAUSE_OVERLAY_STYLE.color,
            alpha: DEFAULT_PAUSE_OVERLAY_STYLE.alpha,
          },
        },
      );
    }
  }

  commit(): void {
    this.displayGraphic.visible = false;
    this.paintGraphic.visible = true;

    const previousDisplay = this.displayGraphic;
    this.displayGraphic = this.paintGraphic;
    this.paintGraphic = previousDisplay;

    this.paintGraphic.visible = false;
    this.paintGraphic.clear();
  }

  clear(): void {
    this.displayGraphic.clear();
    this.paintGraphic.clear();
  }
}
