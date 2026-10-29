import test from 'node:test';
import assert from 'node:assert/strict';
import { pngWithDpi, crc32 } from '../src/export/png.js';
import { fmt, toUnit, fromUnit } from '../src/editor2d/units.js';

// 1×1 transparent PNG
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

test('pHYs chunk is inserted after IHDR with the right resolution and a valid CRC', () => {
  const out = pngWithDpi(PNG, 300);
  const dv = new DataView(out.buffer);
  const at = 33;
  assert.equal(dv.getUint32(at), 9);
  assert.equal(String.fromCharCode(...out.subarray(at + 4, at + 8)), 'pHYs');
  assert.equal(dv.getUint32(at + 8), Math.round(300 / 0.0254)); // 11811 px per metre
  assert.equal(out[at + 16], 1);
  assert.equal(dv.getUint32(at + 17), crc32(out.subarray(at + 4, at + 17)));
  // the rest of the file is untouched
  assert.deepEqual(out.subarray(at + 21), PNG.subarray(at));
});

test('CRC32 matches the reference value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('unit formatting and conversion', () => {
  assert.equal(fmt(530, 'cm'), '53.0 cm');
  assert.equal(fmt(25.4, 'in'), '1.00 in');
  assert.equal(fmt(7, 'mm'), '7 mm');
  assert.equal(fromUnit(toUnit(123.4, 'cm'), 'cm'), 123.4);
});
