import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateShippingCost,
  isShippingMethodAllowedForCountry,
  parseShippingCountry,
} from '../lib/shipping';

test('parseShippingCountry normalizes CZ/SK and rejects unsupported codes', () => {
  assert.equal(parseShippingCountry(undefined), 'CZ');
  assert.equal(parseShippingCountry(''), 'CZ');
  assert.equal(parseShippingCountry('cz'), 'CZ');
  assert.equal(parseShippingCountry('sk'), 'SK');
  assert.equal(parseShippingCountry('DE'), null);
});

test('Slovakia shipping costs 99 CZK under 2000 CZK and 0 CZK at/over 2000 CZK', () => {
  assert.equal(calculateShippingCost(899, 'zasilkovna', 'SK'), 99);
  assert.equal(calculateShippingCost(1999, 'zasilkovna', 'SK'), 99);
  assert.equal(calculateShippingCost(2000, 'zasilkovna', 'SK'), 0);
  assert.equal(calculateShippingCost(2500, 'zasilkovna', 'SK'), 0);
});

test('Czechia shipping keeps 89 CZK Zasilkovna / PPL ParcelShop and free threshold at 2000 CZK', () => {
  assert.equal(calculateShippingCost(899, 'zasilkovna', 'CZ'), 89);
  assert.equal(calculateShippingCost(899, 'ppl_parcelshop', 'CZ'), 89);
  assert.equal(calculateShippingCost(2000, 'zasilkovna', 'CZ'), 0);
});

test('Only Zasilkovna is permitted for Slovakia', () => {
  assert.equal(isShippingMethodAllowedForCountry('zasilkovna', 'SK'), true);
  assert.equal(isShippingMethodAllowedForCountry('ppl_parcelshop', 'SK'), false);
  assert.equal(isShippingMethodAllowedForCountry('ppl_parcelshop', 'CZ'), true);
});
