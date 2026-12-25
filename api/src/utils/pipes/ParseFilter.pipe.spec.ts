import { ArgumentMetadata } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { ParseFilterPipe } from './ParseFilter.pipe';

jest.mock('config/mode', () => ({ isWebMode: jest.fn() }));

const metadata = { type: 'query', data: 'searchString' } as ArgumentMetadata;

describe.each([
  ['bureau', false],
  ['web', true],
])('ParseFilterPipe (%s)', (_name, web) => {
  beforeEach(() => jest.mocked(isWebMode).mockReturnValue(web));

  it.each([
    ['*', '%'],
    ['*atelier*', '%atelier%'],
    ['atelier*', 'atelier%'],
    ['atelier', 'atelier'],
    ['*50%_a*b*', '%50\\%\\_a*b%'],
  ])('« %s » devient « %s »', (filter, expected) => {
    expect(new ParseFilterPipe().transform(filter, metadata)).toBe(expected);
  });
});
