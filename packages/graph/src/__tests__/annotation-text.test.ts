import { AnnotationTextCache } from '../annotations/annotation-text';

/** 6 px par caractère. */
const texts = () => new AnnotationTextCache((text) => text.length * 6);
const rooms = [{ maxWidth: 60, maxLines: 1 }, { maxWidth: 48, maxLines: 2 }];
const fit = (text: string) => texts().wrapToFit('a', text, 10, rooms);

describe('wrapToFit', () => {
  it('prend la première place où le texte tient en entier', () => {
    expect(fit('un deux')).toEqual(expect.objectContaining({ lines: ['un deux'], width: 42 }));
    expect(fit('un deux trois')).toEqual(expect.objectContaining({ lines: ['un deux', 'trois'], width: 42 }));
  });

  it('coupe à la dernière place', () => {
    expect(fit('un deux trois quatre cinq').lines).toEqual(['un deux', 'trois…']);
  });
});
