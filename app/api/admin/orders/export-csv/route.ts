import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function csvEscape(val: unknown): string {
  const str = val == null ? '' : String(val);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const orders = await prisma.order.findMany({
    where: {
      status: { in: ['PAID', 'PROCESSING'] },
    },
    orderBy: { createdAt: 'asc' },
    select: {
      orderNumber: true,
      createdAt: true,
      customerName: true,
      customerEmail: true,
      customerPhone: true,
      totalPrice: true,
      shippingCountry: true,
      shippingMethod: true,
      zasilkovnaId: true,
      zasilkovnaName: true,
      pplId: true,
      pplName: true,
      shippingStreet: true,
      shippingCity: true,
      shippingZip: true,
      packetaPacketId: true,
      trackingNumber: true,
      items: true,
    },
  });

  const headers = [
    'Cislo objednavky',
    'Datum',
    'Zakaznik',
    'Email',
    'Telefon',
    'Zeme',
    'Doprava',
    'Vydejni misto / ID',
    'Nazev mista',
    'Ulice',
    'Mesto',
    'PSC',
    'Cena CZK',
    'Zasilkovna ID',
    'Tracking',
    'Polozky',
  ];

  const rows = orders.map((o) => {
    const itemsList = Array.isArray(o.items)
      ? (o.items as any[])
          .map((i) => `${i?.name || ''}${i?.size ? ` (${i.size})` : ''} x${i?.quantity || 1}`)
          .join(' | ')
      : '';
    const pickupId =
      o.shippingMethod === 'zasilkovna'
        ? o.zasilkovnaId || ''
        : o.shippingMethod === 'ppl_parcelshop'
          ? o.pplId || ''
          : '';
    const pickupName =
      o.shippingMethod === 'zasilkovna'
        ? o.zasilkovnaName || ''
        : o.shippingMethod === 'ppl_parcelshop'
          ? o.pplName || ''
          : '';

    return [
      o.orderNumber,
      o.createdAt.toISOString().slice(0, 10),
      o.customerName,
      o.customerEmail,
      o.customerPhone,
      o.shippingCountry || 'CZ',
      o.shippingMethod,
      pickupId,
      pickupName,
      o.shippingStreet || '',
      o.shippingCity || '',
      o.shippingZip || '',
      Number(o.totalPrice).toFixed(0),
      o.packetaPacketId || '',
      o.trackingNumber || '',
      itemsList,
    ]
      .map(csvEscape)
      .join(';');
  });

  // UTF-8 BOM for clean Czech Excel opening
  const csv = `\uFEFF${[headers.map(csvEscape).join(';'), ...rows].join('\r\n')}\r\n`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ufosport-k-odeslani-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
