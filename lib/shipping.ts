export type ShippingCountry = 'CZ' | 'SK';

export const FREE_SHIPPING_THRESHOLD = 2000;
export const ZASILKOVNA_COST = 89;
export const ZASILKOVNA_SK_COST = 99;
export const PPL_ADDRESS_COST = 99;
export const PPL_PARCELSHOP_COST = 89;

export function parseShippingCountry(country?: unknown): ShippingCountry | null {
  if (country === undefined || country === null || country === '') return 'CZ';
  if (typeof country !== 'string') return null;
  const upper = country.trim().toUpperCase();
  if (upper === 'CZ' || upper === 'SK') return upper;
  return null;
}

export function normalizeShippingCountry(country?: string | null): ShippingCountry {
  return parseShippingCountry(country) ?? 'CZ';
}

export function isShippingMethodAllowedForCountry(
  method: string,
  country: ShippingCountry
): boolean {
  if (country === 'SK') {
    return method === 'zasilkovna';
  }
  return method === 'zasilkovna' || method === 'ppl_parcelshop' || method === 'ppl_address';
}

export function calculateShippingCost(
  subtotal: number,
  method: string = 'zasilkovna',
  country: string | null = 'CZ'
): number {
  if (subtotal >= FREE_SHIPPING_THRESHOLD) return 0;

  const resolvedCountry = normalizeShippingCountry(country);
  if (resolvedCountry === 'SK') {
    return ZASILKOVNA_SK_COST;
  }

  switch (method) {
    case 'ppl_address':
      return PPL_ADDRESS_COST;
    case 'ppl_parcelshop':
      return PPL_PARCELSHOP_COST;
    case 'zasilkovna':
    default:
      return ZASILKOVNA_COST;
  }
}

export function getShippingLabel(
  subtotal: number,
  method: string = 'zasilkovna',
  country: string | null = 'CZ'
): string {
  const cost = calculateShippingCost(subtotal, method, country);
  return cost === 0 ? 'ZDARMA' : `${cost} Kč`;
}

export function getAmountToFreeShipping(subtotal: number): number {
  if (subtotal >= FREE_SHIPPING_THRESHOLD) return 0;
  return FREE_SHIPPING_THRESHOLD - subtotal;
}
