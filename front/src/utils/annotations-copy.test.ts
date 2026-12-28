import { annotationsToHtml, annotationsToText, type CopiedAnnotations } from './annotations-copy';

const content = (patch: Partial<CopiedAnnotations> = {}): CopiedAnnotations => ({
  title: 'Cuisine',
  summary: 'Calme <au début>\npuis agité & bruyant',
  groups: [
    { name: null, items: [{ time: '10:00', row: 'Lieu · Salon', text: 'Pause', hidden: false }] },
    { name: 'Stress', items: [{ time: '10:05 – 10:10', row: '', text: '<b>cri</b>', hidden: true }] },
  ],
  hiddenLabel: 'masquée',
  ...patch,
});

it('en texte : titre, synthèse puis les listes', () => {
  expect(annotationsToText(content())).toBe(
    'Cuisine\n\nCalme <au début>\npuis agité & bruyant\n\n10:00\tPause (Lieu · Salon)\n\nStress\n10:05 – 10:10\t<b>cri</b> (masquée)',
  );
  expect(annotationsToText(content({ summary: '', groups: [] }))).toBe('Cuisine');
});

it('mis en forme : la synthèse et les textes sont échappés', () => {
  expect(annotationsToHtml(content())).toBe(
    '<h2>Cuisine</h2><p>Calme &lt;au début&gt;<br>puis agité &amp; bruyant</p>'
    + '<ul><li><b>10:00</b> Pause <i>(Lieu · Salon)</i></li></ul>'
    + '<h3>Stress</h3><ul><li><b>10:05 – 10:10</b> &lt;b&gt;cri&lt;/b&gt; <i>(masquée)</i></li></ul>',
  );
  expect(annotationsToHtml(content({ summary: '', groups: [] }))).toBe('<h2>Cuisine</h2>');
});
