import test from 'node:test';
import assert from 'node:assert/strict';
import { enforceWhiteEmailHtml } from '../lib/email';
import {
  extractPacketaLabelBase64,
  extractPacketaPacketResult,
  normalizePacketAttributes,
} from '../lib/packeta-api';

test('enforceWhiteEmailHtml enforces light-only scheme and replaces dark backgrounds while preserving 1px hairlines', () => {
  const input = `<html><head><meta name="color-scheme: light"><meta name="supported-color-scheme: light"></head><body bgcolor="#000000" style="background:#000000;"><div style="height:1px;background:#000000;">&nbsp;</div><td style="background-color: black;">hi</td></body></html>`;
  const out = enforceWhiteEmailHtml(input);

  assert.match(out, /<meta name="color-scheme" content="light only">/);
  assert.match(out, /<meta name="supported-color-schemes" content="light only">/);
  assert.match(out, /bgcolor="#ffffff"/);
  assert.match(out, /style="background:#ffffff;"/);
  assert.match(out, /style="background-color: #ffffff;"/);
  assert.match(out, /height:1px;background:#000000;/);
});

test('normalizePacketAttributes defaults eshop to ufosport.cz and supplies surname fallback', () => {
  const normalized = normalizePacketAttributes({
    number: 'UFO26049',
    name: 'Vojta',
    surname: '',
    email: 'test@example.com',
    phone: '+420777123456',
    addressId: '20090',
    value: 897,
    weight: 0.5,
    eshop: 'UFOSport',
  });

  assert.equal(normalized.name, 'Vojta');
  assert.equal(normalized.surname, 'Vojta');
  assert.equal(normalized.eshop, 'ufosport.cz');

  const multi = normalizePacketAttributes({
    number: 'UFO26050',
    name: 'Jan Karel Novák',
    surname: '',
    email: 'test@example.com',
    phone: '+420777123456',
    addressId: '20090',
    value: 500,
    eshop: 'ufosport.cz',
  });

  assert.equal(multi.name, 'Jan');
  assert.equal(multi.surname, 'Karel Novák');
});

test('extractPacketaPacketResult parses nested <result> from Packeta XML response', () => {
  const nested = extractPacketaPacketResult({
    status: 'ok',
    result: {
      id: '4665757012',
      barcode: 'Z4665757012',
      barcodeText: 'Z 466 5757 012',
    },
  });
  assert.deepEqual(nested, { id: '4665757012', barcode: 'Z4665757012' });

  const flat = extractPacketaPacketResult({ id: '123456' });
  assert.deepEqual(flat, { id: '123456', barcode: 'Z123456' });
});

test('extractPacketaLabelBase64 extracts Base64 PDF content from Packeta XML response', () => {
  const pdfB64 = extractPacketaLabelBase64({
    status: 'ok',
    result: 'JVBERi0xLjcK',
  });
  assert.equal(pdfB64, 'JVBERi0xLjcK');
});
