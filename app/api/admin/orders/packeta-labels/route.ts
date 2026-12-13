import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  createPacketaClient,
  PACKETA_LABEL_FORMATS,
  type PacketaLabelFormat,
} from '@/lib/packeta-api';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const orders = await prisma.order.findMany({
    where: {
      shippingMethod: 'zasilkovna',
      packetaPacketId: { not: null },
      status: { in: ['PAID', 'PROCESSING'] },
    },
    orderBy: { createdAt: 'asc' },
    select: {
      orderNumber: true,
      packetaPacketId: true,
    },
  });

  const packetIds = orders
    .map((o) => o.packetaPacketId)
    .filter((id): id is string => Boolean(id));

  if (packetIds.length === 0) {
    return NextResponse.json(
      { error: 'Žádné zaplacené neodeslané Zásilkovna objednávky se štítkem.' },
      { status: 404 }
    );
  }

  const requestedFormat = request.nextUrl.searchParams.get('format') || 'A6 on A4';
  const format: PacketaLabelFormat = (PACKETA_LABEL_FORMATS as readonly string[]).includes(
    requestedFormat
  )
    ? (requestedFormat as PacketaLabelFormat)
    : 'A6 on A4';

  try {
    const client = createPacketaClient();
    const pdfBuffer = await client.packetsLabelsPdf(packetIds, format, 0);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="stitky-zasilkovna-${new Date().toISOString().slice(0, 10)}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Failed to fetch bulk Packeta labels PDF:', error);
    return NextResponse.json(
      { error: 'Nepodařilo se stáhnout hromadné štítky ze Zásilkovny' },
      { status: 500 }
    );
  }
}
