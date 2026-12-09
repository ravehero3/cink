/**
 * Central configuration and helpers for Made-to-Order ("Výroba na objednávku") products.
 *
 * Edit ONLY this file to adjust production lead times, shipping windows,
 * the Christmas cutoff date, or per-product overrides.
 */

export interface MadeToOrderConfig {
  /** Minimum business/calendar days to order blank garment and print */
  MADE_TO_ORDER_MIN_DAYS: number;
  /** Maximum days to order blank garment and print */
  MADE_TO_ORDER_MAX_DAYS: number;
  /** Minimum carrier transit days (Zásilkovna / PPL) */
  SHIPPING_MIN_DAYS: number;
  /** Maximum carrier transit days (Zásilkovna / PPL) */
  SHIPPING_MAX_DAYS: number;
  /** Last order timestamp (Europe/Prague) guaranteed to arrive before Christmas */
  CHRISTMAS_CUTOFF: string;
}

/** Global defaults for all made-to-order items */
export const MADE_TO_ORDER_DEFAULTS: MadeToOrderConfig = {
  MADE_TO_ORDER_MIN_DAYS: 10, // production + print, minimum
  MADE_TO_ORDER_MAX_DAYS: 14, // production + print, maximum
  SHIPPING_MIN_DAYS: 1,       // carrier minimum
  SHIPPING_MAX_DAYS: 3,       // carrier maximum
  // Dec 7 + 14 production days + 3 shipping days = Dec 24 (last safe window for Christmas)
  CHRISTMAS_CUTOFF: '2026-12-07T23:59:59+01:00',
};

/**
 * Per-product overrides keyed by product slug.
 * Example:
 * 'cerna-mikina-s-mimozemstanem': { MADE_TO_ORDER_MAX_DAYS: 16 }
 */
export const MADE_TO_ORDER_PRODUCT_OVERRIDES: Record<string, Partial<MadeToOrderConfig>> = {};

/**
 * All product slugs converted from the ended preorder drop to Made-to-Order.
 * Kept in sync with DB `Product.isMadeToOrder = true` so cart/checkout/email
 * helpers work reliably even for items already in a customer's cart.
 */
export const MADE_TO_ORDER_SLUGS = new Set<string>([
  'teplakovka-s-mimozemstanem',
  'teplaky-s-mimozemstanem',
  'cerna-mikina-s-mimozemstanem',
  'trucker-ksiltovka-ravehero-3',
  'rave-hero-3-camo-snapback',
  'cerno-seda-snapback-rave-hero-3',
  'trucker-ksiltovka-s-mimozemstanem-ruzova',
  'trucker-ksiltovka-s-mimozemstanem-zelena',
  'trucker-ksiltovka-s-mimozemstanem-cerna',
  'trucker-ksiltovka-s-mimozemstanem-modra',
  'trucker-ksiltovka-s-mimozemstanem-svetle-modra',
  'trucker-ksiltovka-s-mimozemstanem-zluta',
  'trucker-ksiltovka-s-mimozemstanem-seda',
]);

export interface MadeToOrderContentMeta {
  productInfo?: string;
  sizeFit?: string;
  careInfo?: string;
}

/**
 * Optional per-product accordion text fallback / admin checklist.
 * NOTE: Placeholder strings containing `[DOPLNIT:` are strictly internal
 * and are NEVER rendered on customer-facing pages.
 */
export const MADE_TO_ORDER_CONTENT_MAP: Record<string, MadeToOrderContentMeta> = {
  'teplakovka-s-mimozemstanem': {
    // [DOPLNIT: způsob tisku (např. sítotisk / DTF)]
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'teplaky-s-mimozemstanem': {
    // [DOPLNIT: způsob tisku]
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'cerna-mikina-s-mimozemstanem': {
    // [DOPLNIT: způsob tisku]
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-ravehero-3': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'rave-hero-3-camo-snapback': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'cerno-seda-snapback-rave-hero-3': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-ruzova': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-zelena': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-cerna': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-modra': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-svetle-modra': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-zluta': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
  'trucker-ksiltovka-s-mimozemstanem-seda': {
    productInfo: '[DOPLNIT: materiál, gramáž, způsob tisku]',
    sizeFit: '[DOPLNIT: rozměry v cm]',
    careInfo: '[DOPLNIT: pokyny z etikety]',
  },
};

export function isMadeToOrderProduct(
  product?: { isMadeToOrder?: boolean | null; slug?: string | null } | null
): boolean {
  if (!product) return false;
  if (product.isMadeToOrder === true) return true;
  if (product.isMadeToOrder === false) return false;
  return Boolean(product.slug && MADE_TO_ORDER_SLUGS.has(product.slug));
}

export function isMadeToOrderSlug(slug?: string | null): boolean {
  return Boolean(slug && MADE_TO_ORDER_SLUGS.has(slug));
}

export function getMadeToOrderConfig(slug?: string | null): MadeToOrderConfig {
  const override = slug ? MADE_TO_ORDER_PRODUCT_OVERRIDES[slug] : undefined;
  return {
    ...MADE_TO_ORDER_DEFAULTS,
    ...(override || {}),
  };
}

/** Check whether a string is empty or contains an internal [DOPLNIT placeholder */
export function isMissingOrPlaceholder(value?: string | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.includes('[DOPLNIT');
}

/** Return Prague calendar YYYY-MM-DD for a given Date */
function getPragueCalendarYmd(date: Date): { year: number; month: number; day: number } {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [y, m, d] = formatted.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function addCalendarDays(
  ymd: { year: number; month: number; day: number },
  days: number
): { year: number; month: number; day: number } {
  // Use UTC noon so DST transitions never shift the calendar day
  const dt = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

export function formatCzechDateRange(
  start: { year: number; month: number; day: number },
  end: { year: number; month: number; day: number }
): string {
  if (start.year === end.year && start.month === end.month) {
    return `${start.day}.–${end.day}. ${end.month}.`;
  }
  if (start.year === end.year) {
    return `${start.day}. ${start.month}. – ${end.day}. ${end.month}.`;
  }
  return `${start.day}. ${start.month}. ${start.year} – ${end.day}. ${end.month}. ${end.year}`;
}

export interface DeliveryEstimateResult {
  formatted: string;
  isAfterChristmas: boolean;
  earliest: { year: number; month: number; day: number };
  latest: { year: number; month: number; day: number };
}

/**
 * Compute dynamic Czech delivery estimate range:
 * earliest = today (Europe/Prague) + MADE_TO_ORDER_MIN_DAYS + SHIPPING_MIN_DAYS
 * latest   = today (Europe/Prague) + MADE_TO_ORDER_MAX_DAYS + SHIPPING_MAX_DAYS
 */
export function getMadeToOrderDeliveryEstimate(
  slug?: string | null,
  now: Date = new Date()
): DeliveryEstimateResult {
  const cfg = getMadeToOrderConfig(slug);
  const todayPrague = getPragueCalendarYmd(now);

  const earliest = addCalendarDays(
    todayPrague,
    cfg.MADE_TO_ORDER_MIN_DAYS + cfg.SHIPPING_MIN_DAYS
  );
  const latest = addCalendarDays(
    todayPrague,
    cfg.MADE_TO_ORDER_MAX_DAYS + cfg.SHIPPING_MAX_DAYS
  );

  // Flag orders whose latest estimated arrival is after Dec 24 of the cutoff year (or rolls into Jan)
  const cutoffYear = getPragueCalendarYmd(new Date(cfg.CHRISTMAS_CUTOFF)).year;
  const isAfterDec24 =
    (latest.year === cutoffYear && latest.month === 12 && latest.day > 24) ||
    (latest.year === cutoffYear + 1 && latest.month === 1 && todayPrague.year === cutoffYear && todayPrague.month === 12);

  return {
    formatted: formatCzechDateRange(earliest, latest),
    isAfterChristmas: isAfterDec24,
    earliest,
    latest,
  };
}

export function isBeforeChristmasCutoff(
  cutoffIso: string = MADE_TO_ORDER_DEFAULTS.CHRISTMAS_CUTOFF,
  now: Date = new Date()
): boolean {
  return now.getTime() < new Date(cutoffIso).getTime();
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function getCountdownToCutoff(
  cutoffIso: string = MADE_TO_ORDER_DEFAULTS.CHRISTMAS_CUTOFF,
  nowMs: number = Date.now()
): CountdownParts | null {
  const diff = new Date(cutoffIso).getTime() - nowMs;
  if (diff <= 0) return null;
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds };
}

export function formatCutoffDateCzech(
  cutoffIso: string = MADE_TO_ORDER_DEFAULTS.CHRISTMAS_CUTOFF
): string {
  const d = new Date(cutoffIso);
  return d.toLocaleDateString('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'Europe/Prague',
  });
}

export function analyzeCartComposition(
  items: Array<{ isMadeToOrder?: boolean; slug?: string }>
): { hasMadeToOrder: boolean; hasInStock: boolean; isMixed: boolean } {
  let hasMadeToOrder = false;
  let hasInStock = false;
  for (const item of items) {
    if (isMadeToOrderProduct({ isMadeToOrder: item.isMadeToOrder, slug: item.slug })) {
      hasMadeToOrder = true;
    } else {
      hasInStock = true;
    }
  }
  return {
    hasMadeToOrder,
    hasInStock,
    isMixed: hasMadeToOrder && hasInStock,
  };
}
