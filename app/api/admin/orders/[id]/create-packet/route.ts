import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { ensurePacketaPacketForOrder } from '@/lib/packeta-order';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    const result = await ensurePacketaPacketForOrder(params.id);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    if (result.skipped) {
      return NextResponse.json(
        { error: result.reason },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      packetId: result.packetId,
      barcode: result.barcode,
    });
  } catch (error) {
    console.error('Error in create packet route:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
