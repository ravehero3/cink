'use client';

import { useState, useEffect } from 'react';
import {
  getMadeToOrderConfig,
  getCountdownToCutoff,
  getMadeToOrderDeliveryEstimate,
  formatCutoffDateCzech,
  type CountdownParts,
} from '@/lib/made-to-order';

function pad(n: number) {
  return n.toString().padStart(2, '0');
}

function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

/**
 * Small neutral badge shown on made-to-order product cards (listings, search, wishlist).
 */
export function MadeToOrderCardBadge() {
  return (
    <div
      className="preorder-wrap preorder-badge-on-image"
      style={{ pointerEvents: 'none' }}
    >
      <span
        style={{
          fontFamily: '"Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
          fontSize: '10px',
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          fontStretch: 'condensed',
          padding: '3px 7px',
          borderRadius: '2px',
          backgroundColor: '#fff',
          color: '#000',
          border: '1px solid #000',
          display: 'inline-block',
        }}
      >
        NA OBJEDNÁVKU
      </span>
    </div>
  );
}

interface MadeToOrderBoxProps {
  slug?: string;
}

/**
 * Shared Made-to-Order status & Christmas cutoff countdown block for product detail pages.
 * Matches the existing black/white bordered layout of PreorderCountdownBlock.
 * SSR-safe: defers live clock tick until hydration so server & initial client match cleanly.
 */
export function MadeToOrderBox({ slug }: MadeToOrderBoxProps) {
  const config = getMadeToOrderConfig(slug);
  const [hasMounted, setHasMounted] = useState(false);
  const [nowDate, setNowDate] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<CountdownParts | null>(null);

  useEffect(() => {
    setHasMounted(true);

    const update = () => {
      const now = new Date();
      setNowDate(now);
      setTimeLeft(getCountdownToCutoff(config.CHRISTMAS_CUTOFF, now.getTime()));
    };

    update();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const intervalMs = prefersReducedMotion ? 10000 : 1000;
    const id = setInterval(update, intervalMs);
    return () => clearInterval(id);
  }, [config.CHRISTMAS_CUTOFF]);

  const estimate = getMadeToOrderDeliveryEstimate(slug, nowDate || new Date());
  const cutoffFormatted = formatCutoffDateCzech(config.CHRISTMAS_CUTOFF);
  const isBeforeCutoff = hasMounted && timeLeft !== null;

  const cells = timeLeft
    ? [
        { val: timeLeft.days, label: plural(timeLeft.days, 'den', 'dny', 'dnů') },
        { val: timeLeft.hours, label: plural(timeLeft.hours, 'hodina', 'hodiny', 'hodin') },
        { val: timeLeft.minutes, label: plural(timeLeft.minutes, 'minuta', 'minuty', 'minut') },
        { val: timeLeft.seconds, label: plural(timeLeft.seconds, 'sekunda', 'sekundy', 'sekund') },
      ]
    : [];

  return (
    <div
      style={{
        width: '100%',
        border: '1px solid #000',
        background: '#fff',
        color: '#000',
        fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
        fontSize: '14px',
        lineHeight: '21px',
        fontWeight: 400,
        WebkitFontSmoothing: 'antialiased',
        boxSizing: 'border-box',
        marginBottom: 0,
      }}
    >
      {/* Header: title + open status */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          padding: '12px 16px',
          borderBottom: '1px solid #000',
        }}
      >
        <span
          style={{
            fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif',
            fontWeight: 700,
            fontSize: '14px',
            lineHeight: '21px',
            textTransform: 'uppercase',
            letterSpacing: 0,
          }}
        >
          VÝROBA NA OBJEDNÁVKU
        </span>
        <span
          aria-live="polite"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif',
            fontWeight: 700,
            fontSize: '14px',
            lineHeight: '21px',
            textTransform: 'uppercase',
            letterSpacing: 0,
          }}
        >
          <span
            className="mto-dot"
            style={{
              width: '6px',
              height: '6px',
              background: 'currentColor',
              display: 'inline-block',
            }}
          />
          OTEVŘENO
        </span>
      </div>

      {/* Row 1: Christmas cutoff countdown (if active) or January delivery message */}
      {!hasMounted ? (
        <p
          style={{
            margin: 0,
            padding: '12px 16px',
            borderBottom: '1px solid #000',
            fontSize: '14px',
            lineHeight: '21px',
            minHeight: '45px',
          }}
        >
          Objednej včas a stihneme to před Vánoci (do {cutoffFormatted}).
        </p>
      ) : isBeforeCutoff ? (
        <>
          <p
            style={{
              margin: 0,
              padding: '12px 16px',
              borderBottom: '1px solid #000',
              fontSize: '14px',
              lineHeight: '21px',
            }}
          >
            Objednej včas a stihneme to před Vánoci{' '}
            <span style={{ fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif', fontWeight: 700 }}>
              (do {cutoffFormatted})
            </span>
          </p>
          <div
            role="timer"
            aria-live="off"
            aria-label="Odpočet do vánoční uzávěrky objednávek"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              borderBottom: '1px solid #000',
            }}
          >
            {cells.map(({ val, label }, i) => (
              <div
                key={label}
                style={{
                  padding: '12px 12px 10px',
                  borderRight: i < 3 ? '1px solid #000' : 'none',
                  textAlign: 'left',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif',
                    fontWeight: 700,
                    fontSize: '21px',
                    lineHeight: '21px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {pad(val)}
                </span>
                <span
                  style={{
                    display: 'block',
                    marginTop: '6px',
                    fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif',
                    fontWeight: 700,
                    fontSize: '12px',
                    lineHeight: '16px',
                    textTransform: 'uppercase',
                  }}
                >
                  {label}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p
          aria-live="polite"
          style={{
            margin: 0,
            padding: '12px 16px',
            borderBottom: '1px solid #000',
            fontSize: '14px',
            lineHeight: '21px',
          }}
        >
          Objednávky přijaté nyní doručujeme v lednu.
        </p>
      )}

      {/* Row 2: Production & dispatch timeline */}
      <p
        style={{
          margin: 0,
          padding: '12px 16px',
          borderBottom: '1px solid #000',
          fontSize: '14px',
          lineHeight: '21px',
        }}
      >
        Tiskneme až po vaší objednávce. Odeslání do {config.MADE_TO_ORDER_MAX_DAYS} dnů.
      </p>

      {/* Row 3: Dynamic estimated delivery (shown once per page) */}
      <p
        style={{
          margin: 0,
          padding: '12px 16px',
          fontSize: '14px',
          lineHeight: '21px',
        }}
      >
        Odhadované doručení: <strong>{estimate.formatted}</strong>
        {estimate.isAfterChristmas && (
          <span style={{ color: '#444' }}> · Doručení po Vánocích.</span>
        )}
      </p>

      <style>{`
        .mto-dot { animation: mto-blink 1.4s steps(1, end) infinite; }
        @media (prefers-reduced-motion: reduce) {
          .mto-dot { animation: none; }
        }
        @keyframes mto-blink { 50% { opacity: 0; } }
      `}</style>
    </div>
  );
}
