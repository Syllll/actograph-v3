import { anchoredMenuStyle, anchoredPosition } from './anchored-position';

const viewport = { width: 1000, height: 800 };
const size = { width: 300, height: 200 };

it('à droite et sous le point, de l’autre côté s’il n’y a pas la place', () => {
  expect(anchoredPosition({ x: 100, y: 100 }, size, viewport)).toEqual({ left: 112, top: 112 });
  expect(anchoredPosition({ x: 900, y: 700 }, size, viewport)).toEqual({ left: 588, top: 488 });
});

it('toujours dans la fenêtre, même trop petite', () => {
  expect(anchoredPosition({ x: 200, y: 100 }, size, { width: 320, height: 210 })).toEqual({ left: 8, top: 8 });
});

it('sans point : au centre, au tiers de la hauteur', () => {
  expect(anchoredPosition(null, size, viewport)).toEqual({ left: 350, top: 267 });
});

it('menu : du côté où il reste le plus de place, hauteur bornée', () => {
  expect(anchoredMenuStyle({ x: 100, y: 100 }, 300, viewport)).toEqual({ left: '112px', top: '112px', maxHeight: '680px' });
  expect(anchoredMenuStyle({ x: 900, y: 700 }, 300, viewport)).toEqual({ left: '588px', bottom: '112px', maxHeight: '680px' });
});
