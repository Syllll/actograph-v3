/** @jest-environment jsdom */
import { fileNameFrom, saveMcpFile } from './mcp-file';

it.each([
  ['attachment; filename="graphe.svg"; filename*=UTF-8\'\'graphe%20de%20l%E2%80%99%C3%A9t%C3%A9.svg', 'graphe de l’été.svg'],
  ['attachment; filename="releves.csv"', 'releves.csv'],
  ['attachment; filename=releves.csv', 'releves.csv'],
  ['attachment; filename="a \\"b\\".csv"', 'a _b_.csv'],
  ['attachment; filename*=UTF-8\'\'%E0%A4%A; filename="ok.csv"', 'ok.csv'],
  ['attachment; filename="../../etc/passwd"', '_.._etc_passwd'],
  ['attachment; filename*=UTF-8\'\'cod%E2%80%AEgvs.exe', 'codgvs.exe'],
  ['attachment', 'actograph.svg'],
  [undefined, 'actograph.svg'],
])('names the file from %p', (header, name) => {
  expect(fileNameFrom(header, 'image/svg+xml; charset=utf-8')).toBe(name);
});

it('gives no extension to an unknown type', () => {
  expect(fileNameFrom(undefined, 'text/html')).toBe('actograph');
});

it('saves without ever opening the content', () => {
  jest.useFakeTimers();
  const open = jest.spyOn(window, 'open').mockReturnValue(null);
  let saved: { href: string; download: string; target: string } | undefined;
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    saved = { href: this.href, download: this.download, target: this.target };
  });
  const create = jest.fn().mockReturnValue('blob:x');
  const revoke = jest.fn();
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  saveMcpFile({ name: 'graphe.svg', blob: new Blob(['<svg onload="x"/>'], { type: 'image/svg+xml' }) });
  expect(saved).toEqual({ href: 'blob:x', download: 'graphe.svg', target: '' });
  expect(create.mock.calls[0][0].type).toBe('application/octet-stream');
  expect(open).not.toHaveBeenCalled();
  jest.runAllTimers();
  expect(revoke).toHaveBeenCalledWith('blob:x');
  click.mockRestore();
  jest.useRealTimers();
});
