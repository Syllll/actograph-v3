import { CustomBuffer } from '../../import/chronic-v1/qtdatastream/src/buffer';
import types from '../../import/chronic-v1/qtdatastream/src/types';

function stream(hex: string): CustomBuffer {
  return new CustomBuffer(Buffer.from(hex.replace(/\s/g, ''), 'hex'));
}

describe('Qt DataStream reader for .chronic files', () => {
  it('reads nested variants, nulls and UTF-16 strings without shifting the next field', () => {
    const buffer = stream(`
      00000002
      00000002 0061  00000009 00  00000003
        00000002 00 fffffffe
        00000001 00 01
        00000000 01
      00000002 0062  0000000b 00  00000003
        00000004 00e90074 00000000 ffffffff
      0000002a
    `);
    expect(types.QMap.read(buffer)).toEqual({ a: [-2, true, undefined], b: ['ét', '', ''] });
    expect(types.QInt.read(buffer)).toBe(42);
    expect(buffer.remaining()).toBeNull();
  });

  it.each([
    ['03', 'ffffffff', 4294967295],
    ['04', 'fffffffffffffffd', -3],
    ['05', '00000001ffffffff', 8589934591],
    ['06', '4008000000000000', 3],
    ['07', '00e9', 'é'],
    ['08', '00000001 00000002 0061 00000001 00 01', { a: true }],
    ['0a', '00000004 00e90074', 'ét'],
    ['0c', '00000002 ff00', Buffer.from([255, 0])],
    ['0f', '00000500', 1280],
    ['10', '0000000000253d8c 000004d2 01', new Date(1970, 0, 1, 0, 0, 1, 234)],
    ['85', 'fffd', -3],
    ['86', 'ff', -1],
  ] as const)('reads QVariant tag 0x%s and preserves alignment', (tag, payload, expected) => {
    const buffer = stream(`00000001 00000002 0061 000000${tag} 00 ${payload} 0000002a`);
    expect(types.QMap.read(buffer)).toEqual({ a: expected });
    expect(types.QInt.read(buffer)).toBe(42);
  });

  it('reads a local calendar date and consumes the time specification byte', () => {
    // Julian day 2440588, 1234 milliseconds since midnight.
    const buffer = stream('0000000000253d8c 000004d2 01 0000002a');
    expect(types.QDateTime.read(buffer)).toEqual(new Date(1970, 0, 1, 0, 0, 1, 234));
    expect(types.QUInt.read(buffer)).toBe(42);
  });

  it('skips empty and null byte arrays before the next binary chunk', () => {
    const buffer = stream('00000000 ffffffff 00000003 010203');
    expect(types.QByteArray.read(buffer)).toBeNull();
    expect(types.QByteArray.read(buffer)).toBeNull();
    expect(types.QByteArray.read(buffer)).toEqual(Buffer.from([1, 2, 3]));
    expect(buffer.remaining()).toBeNull();
  });
});
