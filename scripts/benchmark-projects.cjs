'use strict';
// Manual benchmark, after building packages/core. No database or UI.
const { performance } = require('node:perf_hooks');
const core = require('../packages/core/dist');
const codes = Array.from({ length: 10 }, (_, i) => 'Code ' + i);
const items = [{
  name: 'Activité', id: 'cat', type: 'category',
  children: codes.map((name, i) => ({ name, id: 'item' + i, type: 'observable' })),
}];
function generate(id, count) {
  const reading = (i, type) => ({
    dateTime: new Date(Date.UTC(2026, 0, id) + i * 1000),
    name: type === 'data' ? codes[i % codes.length] : '',
    type,
  });
  const rows = [reading(0, 'start')];
  for (let i = 0; i < count; i++) rows.push(reading(i, 'data'));
  rows.push(reading(count, 'stop'));
  return core.prepareProjectChronicle({ id, name: 'Observation ' + id, items }, rows);
}
function measure(label, operation) {
  const start = performance.now();
  const result = operation();
  console.log(label, Math.round(performance.now()-start), 'ms');
  return result;
}
const sources = measure('prepare', () =>
  Array.from({ length: 300 }, (_, i) => generate(i + 1, i < 30 ? 5000 : 200)));
const project = core.editProject(core.emptyProject('Test'), sources, {
  add: sources.map(o => o.id),
  criteria: [{ id: 'site', name: 'Site', values: [{id:'a',name:'A'}, {id:'b',name:'B'}] }],
  assignments: sources.map(o => ({observationId:o.id,values:{site:o.id%2?'a':'b'}})),
});
console.log('JSON',Buffer.byteLength(JSON.stringify({project,chronicles:sources})), 'bytes');
measure('duplicates', () => core.projectDuplicates(project,sources));
const snapshot = measure('rows', () => core.projectRows(project,sources));
measure('100 group changes', () => {
  for (let i=0;i<100;i++) core.compareProject(snapshot,i%2?'site':null);
});
const [from,to] = snapshot.protocol.categories[0].codes;
measure('link + analysis', () => core.analyzeProject(core.editProject(project,sources,{
  link:{from:from.key,to:to.key}
}),sources));
