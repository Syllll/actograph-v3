jest.mock('pixi.js', () => {
  class MockDisplayObject {
    eventMode = 'auto';
    children: unknown[] = [];
    addChild(child: unknown) {
      this.children.push(child);
      return child;
    }
    addChildAt(child: unknown, index: number) {
      this.children.splice(index, 0, child);
      return child;
    }
    getChildIndex() {
      return 0;
    }
    removeChild(child: unknown) {
      this.children = this.children.filter((entry) => entry !== child);
      return child;
    }
    destroy() {}
    clear = jest.fn().mockReturnThis();
    rect = jest.fn().mockReturnThis();
    fill = jest.fn().mockReturnThis();
    ellipse = jest.fn().mockReturnThis();
    setFillStyle = jest.fn().mockReturnThis();
    setStrokeStyle = jest.fn().mockReturnThis();
    moveTo = jest.fn().mockReturnThis();
    lineTo = jest.fn().mockReturnThis();
    stroke = jest.fn().mockReturnThis();
  }

  return {
    Application: class {},
    Container: MockDisplayObject,
    Graphics: MockDisplayObject,
    TilingSprite: class extends MockDisplayObject {},
  };
});

import { Application, Container } from 'pixi.js';
import { GraphEngine } from '../engine/GraphEngine';
import type { DataArea } from '../pixi-app/data-area';

function createMockDataArea(): DataArea {
  return {
    getObservation: () => null,
    getProtocol: () => null,
    getGraphRenderOptions: () => ({}),
    getAxisStretch: () => ({ x: 1, y: 1 }),
    getPausePeriods: () => [],
    getSessionGaps: () => [],
    getReadingsPerCategory: () => [],
    getCategoryById: () => null,
    prepareHitArea: jest.fn(),
  } as unknown as DataArea;
}

function createMockAxis() {
  return {
    beginPaint: jest.fn(),
    draw: jest.fn(),
    commitPaint: jest.fn(),
    getAxisStart: () => ({ x: 0, y: 400 }),
    getAxisEnd: () => ({ x: 0, y: 0 }),
    getPosFromCategoryObservable: () => 100,
    getPosFromLabel: () => 100,
    getFriezeInfo: () => null,
  };
}

function createMockXAxis() {
  return {
    beginPaint: jest.fn(),
    draw: jest.fn(),
    commitPaint: jest.fn(),
    getAxisEnd: () => ({ x: 800, y: 400 }),
    getPosFromDateTime: () => 50,
    isTimeRangeActive: () => false,
    getTimeEndPos: () => null,
  };
}

describe('GraphEngine', () => {
  it('prepareWorld draws axes before reading bounds (first paint)', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    let axisStart: { x: number; y: number } | null = null;
    const yAxis = {
      beginPaint: jest.fn(),
      draw: jest.fn(() => {
        axisStart = { x: 0, y: 400 };
      }),
      commitPaint: jest.fn(),
      getAxisStart: () => (axisStart ? { ...axisStart } : null),
      getAxisEnd: () => (axisStart ? { x: 0, y: 0 } : null),
      getPosFromCategoryObservable: () => 100,
      getPosFromLabel: () => 100,
      getFriezeInfo: () => null,
    };
    const xAxis = {
      beginPaint: jest.fn(),
      draw: jest.fn(),
      commitPaint: jest.fn(),
      getAxisEnd: () => (axisStart ? { x: 800, y: 400 } : null),
      getPosFromDateTime: () => 50,
      isTimeRangeActive: () => false,
      getTimeEndPos: () => null,
    };

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: yAxis as never,
      xAxis: xAxis as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    engine.prepareWorld();

    expect(yAxis.draw).toHaveBeenCalled();
    expect(xAxis.draw).toHaveBeenCalled();
    expect(dataArea.prepareHitArea).toHaveBeenCalledWith(
      { x: 0, y: 400 },
      { x: 800, y: 0 },
    );
  });

  it('prepareWorld calls axis draw then layers in order', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const yAxis = createMockAxis();
    const xAxis = createMockXAxis();
    const patternStore = {
      createTilingSprite: jest.fn(),
      release: jest.fn(),
    };

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: yAxis as never,
      xAxis: xAxis as never,
      patternStore: patternStore as never,
    });

    engine.prepareWorld();

    expect(dataArea.prepareHitArea).toHaveBeenCalled();
    expect(yAxis.draw).toHaveBeenCalled();
    expect(xAxis.draw).toHaveBeenCalled();
    expect(yAxis.commitPaint).toHaveBeenCalled();
    expect(xAxis.commitPaint).toHaveBeenCalled();
    expect(engine.worldRoot.children.length).toBe(6);
  });

  it('clips world layers to the plot only while a time range is active', () => {
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);
    let active = true;
    const xAxis = {
      ...createMockXAxis(),
      isTimeRangeActive: () => active,
      getTimeEndPos: () => 780,
    };
    const engine = new GraphEngine({
      app: {} as Application,
      plot,
      dataArea,
      yAxis: createMockAxis() as never,
      xAxis: xAxis as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    engine.prepareWorld();
    expect(engine.getWorldClipRect()).toEqual({ x: 0, y: -400, width: 780, height: 1200 });
    expect((engine.worldRoot as unknown as { mask: unknown }).mask).toBeTruthy();
    expect(engine.worldRoot.children.length).toBe(7);

    active = false;
    engine.prepareWorld();
    expect(engine.getWorldClipRect()).toBeNull();
    expect((engine.worldRoot as unknown as { mask: unknown }).mask).toBeNull();
    expect(engine.worldRoot.children.length).toBe(6);
  });

  it('prepareWorld does not commit axes when bounds are missing', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const yAxis = {
      beginPaint: jest.fn(),
      draw: jest.fn(),
      commitPaint: jest.fn(),
      getAxisStart: () => null,
      getAxisEnd: () => null,
      getPosFromCategoryObservable: () => 100,
      getPosFromLabel: () => 100,
      getFriezeInfo: () => null,
    };
    const xAxis = {
      beginPaint: jest.fn(),
      draw: jest.fn(),
      commitPaint: jest.fn(),
      getAxisEnd: () => null,
      getPosFromDateTime: () => 50,
      isTimeRangeActive: () => false,
      getTimeEndPos: () => null,
    };

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: yAxis as never,
      xAxis: xAxis as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    expect(engine.prepareWorld()).toBe(false);

    expect(yAxis.draw).toHaveBeenCalled();
    expect(xAxis.draw).toHaveBeenCalled();
    expect(yAxis.commitPaint).not.toHaveBeenCalled();
    expect(xAxis.commitPaint).not.toHaveBeenCalled();
    expect(dataArea.prepareHitArea).not.toHaveBeenCalled();
  });

  it('prepareWorld does not clear invisible categories on the display buffer', () => {
    const app = {} as Application;
    const plot = new Container();
    const invisibleCategory = {
      id: 'cat-hidden',
      name: 'Hidden',
      type: 'category',
      graphPreferences: { visible: false },
      children: [],
    };
    const dataArea = {
      ...createMockDataArea(),
      getReadingsPerCategory: () => [{ category: invisibleCategory, readings: [] }],
    } as unknown as DataArea;
    plot.addChild(dataArea as unknown as Container);

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: createMockAxis() as never,
      xAxis: createMockXAxis() as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    const clearSpy = jest.spyOn(engine, 'clearCategoryAllLayers');

    engine.prepareWorld();

    expect(clearSpy).not.toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it('redrawCategory runs full prepareWorld without legacy clear', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: createMockAxis() as never,
      xAxis: createMockXAxis() as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    const prepareSpy = jest.spyOn(engine, 'prepareWorld');
    const clearSpy = jest.spyOn(engine, 'clearCategoryAllLayers');

    engine.redrawCategory('cat-1');

    expect(prepareSpy).toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();

    prepareSpy.mockRestore();
    clearSpy.mockRestore();
  });

  it('redrawObservable runs full prepareWorld', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: createMockAxis() as never,
      xAxis: createMockXAxis() as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    const prepareSpy = jest.spyOn(engine, 'prepareWorld');

    engine.redrawObservable('obs-1');

    expect(prepareSpy).toHaveBeenCalled();

    prepareSpy.mockRestore();
  });

  it('buildContext exposes axis bounds', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: createMockAxis() as never,
      xAxis: createMockXAxis() as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    const bounds = engine.buildContext().getAxisBounds();
    expect(bounds).toEqual({
      bottomLeft: { x: 0, y: 400 },
      topRight: { x: 800, y: 0 },
    });
  });

  it('buildContext.getYPos stays scoped to the category', () => {
    const app = {} as Application;
    const plot = new Container();
    const dataArea = createMockDataArea();
    plot.addChild(dataArea as unknown as Container);

    const yAxis = {
      ...createMockAxis(),
      getPosFromCategoryObservable: () => -1,
      getPosFromLabel: () => 999,
    };

    const engine = new GraphEngine({
      app,
      plot,
      dataArea,
      yAxis: yAxis as never,
      xAxis: createMockXAxis() as never,
      patternStore: { createTilingSprite: jest.fn(), release: jest.fn() } as never,
    });

    expect(engine.buildContext().getYPos('cat-1', 'On')).toBe(-1);
  });
});
