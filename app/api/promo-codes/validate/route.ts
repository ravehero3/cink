import { NextRequest, NextResponse } from 'next/server';
import { validatePromoCode } from '@/lib/promo';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`promo-validate:ip:${ip}`, 25, 10 * 60 * 1000);
  if (!ipLimit.allowed) {
    return rateLimitResponse(
      'Příliš mnoho pokusů o ověření kódu. Zkuste to prosím za chvíli.',
      ipLimit.retryAfterSeconds
    );
  }

  // Global switch to disable all discounts
  if (process.env.DISCOUNTS_ENABLED !== 'true') {
    return NextResponse.json({ valid: false, reason: 'Discounts are disabled' }, { status: 200 });
  }
  try {
    const body = await request.json();
    const { code, orderAmount, email, preview } = body;

    if (!code || typeof code !== 'string' || !code.trim()) {
      return NextResponse.json({ error: 'Promo kód je povinný' }, { status: 400 });
    }

    const numericOrderAmount = Number(orderAmount);
    if (!numericOrderAmount || numericOrderAmount <= 0 || isNaN(numericOrderAmount)) {
      return NextResponse.json({ error: 'Neplatná částka objednávky' }, { status: 400 });
    }

    const result = await validatePromoCode(code, numericOrderAmount, email, {
      allowDeferredEmailCheck: Boolean(preview),
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      {
        valid: true,
        code: result.promo.code,
        discountAmount: result.discountAmount,
        discountType: result.discountType,
        discountValue: result.discountValue,
        requiresEmailVerification: result.requiresEmailVerification,
        message: result.requiresEmailVerification
          ? `Sleva ${result.discountAmount} Kč bude ověřena po zadání e-mailu v pokladně`
          : `Sleva ${result.discountAmount} Kč byla použita`,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error validating promo code:', error);
    return NextResponse.json(
      { error: 'Došlo k chybě při ověřování promo kódu' },
      { status: 500 }
    );
  }
}
