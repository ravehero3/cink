/**
 * Shared GoPay REST API helper (OAuth2 + payment verification).
 * Always verify payment status directly with GoPay rather than trusting
 * webhook request bodies or client-submitted amounts.
 */

export function getGopayBaseUrl(): string {
  const isProduction = process.env.GOPAY_ENVIRONMENT === 'production';
  return isProduction
    ? 'https://gate.gopay.cz/api'
    : 'https://gw.sandbox.gopay.com/api';
}

export async function getGopayAccessToken(
  gopayBaseUrl: string = getGopayBaseUrl()
): Promise<string | null> {
  const clientId = process.env.GOPAY_CLIENT_ID;
  const clientSecret = process.env.GOPAY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  try {
    const tokenResponse = await fetch(`${gopayBaseUrl}/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=payment-all',
    });

    if (!tokenResponse.ok) {
      console.error('GoPay OAuth error:', await tokenResponse.text());
      return null;
    }

    const tokenData = await tokenResponse.json();
    return tokenData.access_token || null;
  } catch (error) {
    console.error('Failed to get GoPay access token:', error);
    return null;
  }
}

export interface GopayPaymentStatus {
  id: number | string;
  state: string;
  amount: number;
  currency: string;
  order_number?: string;
  gw_url?: string;
  [key: string]: unknown;
}

export async function fetchGopayPaymentStatus(
  paymentId: string,
  providedAccessToken?: string
): Promise<{ ok: true; data: GopayPaymentStatus } | { ok: false; status: number; error: string }> {
  const gopayBaseUrl = getGopayBaseUrl();
  const accessToken = providedAccessToken ?? await getGopayAccessToken(gopayBaseUrl);
  if (!accessToken) {
    return { ok: false, status: 500, error: 'Failed to authenticate with GoPay' };
  }

  try {
    const res = await fetch(`${gopayBaseUrl}/payments/payment/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        error: errText || `GoPay API returned ${res.status}`,
      };
    }

    const data = (await res.json()) as GopayPaymentStatus;
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      status: 502,
      error: error instanceof Error ? error.message : 'GoPay network error',
    };
  }
}
