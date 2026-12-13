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

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    select: {
      orderNumber: true,
      packetaPacketId: true,
    },
  });

  if (!order) {
    return NextResponse.json({ error: 'Objednávka nenalezena' }, { status: 404 });
  }

  if (!order.packetaPacketId) {
    return NextResponse.json(
      { error: 'Objednávka zatím nemá vytvořenou zásilku v Zásilkovně' },
      { status: 400 }
    );
  }

  const requestedFormat = request.nextUrl.searchParams.get('format') || 'A6 on A6';
  const format: PacketaLabelFormat = (PACKETA_LABEL_FORMATS as readonly string[]).includes(
    requestedFormat
  )
    ? (requestedFormat as PacketaLabelFormat)
    : 'A6 on A6';

  try {
    const client = createPacketaClient();
    const pdfBuffer = await client.packetLabelPdf(order.packetaPacketId, format, 0);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="stitek-${order.orderNumber}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Failed to fetch Packeta label PDF:', error);
    return NextResponse.json(
      { error: 'Nepodařilo se stáhnout štítek ze Zásilkovny' },
      { status: 500 }
    );
  }
}
