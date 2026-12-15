/*
 * node-qtdatastream
 * https://github.com/magne4000/node-qtdatastream
 *
 * Copyright (c) 2017 Joël Charles
 * Licensed under the MIT license.
 */

import type { CustomBuffer } from './buffer';
import { julianDayToDate } from './util';

// Read-only subset for Chronic v1. The extension map can contain nested
// QVariant values, including types the main observation parser never reads.
const QInt = { read: (buffer: CustomBuffer) => buffer.readInt32BE() };
const QUInt = { read: (buffer: CustomBuffer) => buffer.readUInt32BE() };
const QInt64 = { read: (buffer: CustomBuffer) => buffer.readInt64BE() };
const QDouble = { read: (buffer: CustomBuffer) => buffer.readDoubleBE() };
const QBool = { read: (buffer: CustomBuffer) => Boolean(buffer.readInt8()) };

const QByteArray = {
  read(buffer: CustomBuffer): Buffer | null {
    const size = QUInt.read(buffer);
    return size === 0 || size === 0xffffffff ? null : buffer.slice(size);
  },
};

const QString = {
  read(buffer: CustomBuffer): string {
    const bytes = QByteArray.read(buffer);
    if (!bytes || bytes.length % 2 !== 0) return '';
    return bytes.swap16().toString('ucs2');
  },
};

const QDateTime = {
  read(buffer: CustomBuffer): Date {
    const date = julianDayToDate(QInt64.read(buffer));
    const milliseconds = QUInt.read(buffer);
    buffer.readInt8(); // Time specification. Chronic v1 keeps the local wall time.
    date.setMilliseconds(milliseconds);
    return date;
  },
};

function readList<T>(buffer: CustomBuffer, read: (input: CustomBuffer) => T): T[] {
  const size = QUInt.read(buffer);
  const values: T[] = [];
  for (let i = 0; i < size; i++) values.push(read(buffer));
  return values;
}

const QMap = {
  read(buffer: CustomBuffer): Record<string, unknown> {
    const size = QUInt.read(buffer);
    const values: Record<string, unknown> = {};
    for (let i = 0; i < size; i++) {
      const key = QString.read(buffer);
      Object.defineProperty(values, key, {
        value: readVariant(buffer),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return values;
  },
};

// Numeric tags in the QVariant wire format used by Chronic v1.
const variantReaders = new Map<number, (buffer: CustomBuffer) => unknown>([
  [0, () => undefined],
  [1, QBool.read],
  [2, QInt.read],
  [3, QUInt.read],
  [4, QInt64.read],
  [5, (buffer) => buffer.readUInt64BE()],
  [6, QDouble.read],
  [7, (buffer) => buffer.slice(2).swap16().toString('ucs2')],
  [8, QMap.read],
  [9, (buffer) => readList(buffer, readVariant)],
  [10, QString.read],
  [11, (buffer) => readList(buffer, QString.read)],
  [12, QByteArray.read],
  [15, QUInt.read], // QTime
  [16, QDateTime.read],
  [133, (buffer) => buffer.readInt16BE()],
  [134, (buffer) => buffer.readInt8()],
]);

function readVariant(buffer: CustomBuffer): unknown {
  const tag = QUInt.read(buffer);
  QBool.read(buffer); // Qt writes a null flag before the typed payload.
  const read = variantReaders.get(tag);
  if (!read) throw new Error(`Unsupported QVariant type ${tag}`);
  return read(buffer);
}

export default { QBool, QInt, QUInt, QInt64, QDouble, QByteArray, QString, QDateTime, QMap };
