import { TimeDisplayFormatEnum } from '@actograph/core';
import { friezeAxisDefaultsFromMeta, graphRenderOptionsFromMeta } from './graph-render-meta';

it('uses the same normalized axes for analysis and independent mini-graphs', () => {
  expect(graphRenderOptionsFromMeta(null)).toMatchObject({
    xAxisFontSize: 12, yAxisFontSize: 12, xAxisLabelOrientation: 45,
    timeDisplayFormat: TimeDisplayFormatEnum.Auto,
  });
  expect(graphRenderOptionsFromMeta({ graphXAxisFontSize: 24, graphYAxisFontSize: 5,
    graphXAxisLabelOrientation: -45, timeDisplayFormat: 'invalid' })).toMatchObject({
    xAxisFontSize: 24, yAxisFontSize: 10, xAxisLabelOrientation: -45,
    timeDisplayFormat: TimeDisplayFormatEnum.Auto,
  });
});

it('reads the calendar axis unit and origin, historical values by default', () => {
  expect(graphRenderOptionsFromMeta({})).toMatchObject({ graphAxisUnit: 'auto', graphAxisOrigin: null });
  expect(graphRenderOptionsFromMeta({ graphAxisUnit: 'year', graphAxisOrigin: '2006-01-01',
    graphTimeRange: { start: '2010-01-01T00:00:00Z', end: '2012-01-01T00:00:00Z' } }))
    .toMatchObject({ graphAxisUnit: 'year', graphAxisOrigin: '2006-01-01' });
  expect(graphRenderOptionsFromMeta({ graphAxisUnit: 'week', graphAxisOrigin: 'hier' }))
    .toMatchObject({ graphAxisUnit: 'auto', graphAxisOrigin: null });
  // La plage visible n'est jamais une option de rendu : le mini-graphe ne l'applique pas.
  expect(graphRenderOptionsFromMeta({ graphTimeRange: { start: '2010-01-01', end: '2011-01-01' } }))
    .not.toHaveProperty('graphTimeRange');
});

it('reads the frieze height and category groups, historical layout by default', () => {
  expect(graphRenderOptionsFromMeta({})).toMatchObject({ graphFriezeHeight: 40, categoryGroups: [] });
  expect(graphRenderOptionsFromMeta({ graphFriezeHeight: 26,
    categoryGroups: [{ name: 'Emploi', showTitle: false }] }))
    .toMatchObject({ graphFriezeHeight: 26, categoryGroups: [{ name: 'Emploi', showTitle: false }] });
});

it('reads the frieze label mode, off by default', () => {
  expect(graphRenderOptionsFromMeta({})).toMatchObject({ graphFriezeLabels: 'off' });
  expect(graphRenderOptionsFromMeta({ graphFriezeLabels: 'auto' })).toMatchObject({ graphFriezeLabels: 'auto' });
  expect(graphRenderOptionsFromMeta({ graphFriezeLabels: 'partout' })).toMatchObject({ graphFriezeLabels: 'off' });
});

it('resets the frieze axes to the profile values, general values otherwise', () => {
  expect(friezeAxisDefaultsFromMeta(null)).toEqual({ graphFriezeHeight: 40, graphFriezeLabels: 'off' });
  expect(friezeAxisDefaultsFromMeta({ graphFriezeHeight: 60, graphFriezeLabels: 'inside' }))
    .toEqual({ graphFriezeHeight: 40, graphFriezeLabels: 'off' });
  expect(friezeAxisDefaultsFromMeta({ profile: 'parcours', graphFriezeHeight: 60, graphFriezeLabels: 'inside' }))
    .toEqual({ graphFriezeHeight: 26, graphFriezeLabels: 'auto' });
});
