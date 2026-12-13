import { prisma, withRetry } from '@/lib/prisma';
import { createPacketaClient, PacketaAPIError } from '@/lib/packeta-api';

export type EnsurePacketaResult =
  | { ok: true; skipped: true; reason: string }
  | { ok: true; skipped: false; packetId: string; barcode: string }
  | { ok: false; error: string; status: number };

/**
 * Create a Packeta (Zásilkovna) shipment for an order if it uses Zásilkovna
 * delivery and does not yet have a packet ID. Never overwrites an existing
 * packet ID and stores a user-friendly error message on failure.
 */
export async function ensurePacketaPacketForOrder(
  orderId: string
): Promise<EnsurePacketaResult> {
  const order = await withRetry(() =>
    prisma.order.findUnique({ where: { id: orderId } })
  );

  if (!order) {
    return { ok: false, error: 'Objednávka nenalezena', status: 404 };
  }

  if (order.shippingMethod !== 'zasilkovna' || !order.zasilkovnaId) {
    return {
      ok: true,
      skipped: true,
      reason: 'Objednávka nevyužívá Zásilkovnu',
    };
  }

  if (order.packetaPacketId) {
    return {
      ok: true,
      skipped: true,
      reason: 'Zásilka v Zásilkovně je již vytvořena',
    };
  }

  try {
    const packetaClient = createPacketaClient();
    const items = Array.isArray(order.items) ? (order.items as any[]) : [];
    const totalWeight = items.reduce(
      (sum: number, item: any) => sum + (Number(item?.quantity) || 1) * 0.5,
      0
    );

    const packet = await packetaClient.createPacket({
      number: order.orderNumber,
      name: order.customerName,
      surname: '',
      email: order.customerEmail,
      phone: order.customerPhone,
      addressId: order.zasilkovnaId,
      value: Number(order.totalPrice),
      weight: Math.max(totalWeight, 0.5),
      eshop: process.env.PACKETA_ESHOP || 'ufosport.cz',
    });

    await withRetry(() =>
      prisma.order.updateMany({
        where: { id: order.id, packetaPacketId: null },
        data: {
          packetaPacketId: packet.id,
          trackingNumber: packet.barcode,
          packetaError: null,
        },
      })
    );

    return {
      ok: true,
      skipped: false,
      packetId: packet.id,
      barcode: packet.barcode,
    };
  } catch (error) {
    let userFriendlyMessage =
      'Chyba při komunikaci se Zásilkovnou. Zkuste to prosím znovu.';

    if (error instanceof PacketaAPIError) {
      userFriendlyMessage = error.userFriendlyMessage;
    } else if (error instanceof Error) {
      if (error.message.includes('Packeta API password not configured')) {
        userFriendlyMessage =
          'Zásilkovna API heslo není správně nakonfigurováno. Kontaktujte podporu.';
      } else {
        userFriendlyMessage = error.message;
      }
    }

    try {
      await withRetry(() =>
        prisma.order.update({
          where: { id: order.id },
          data: { packetaError: userFriendlyMessage },
        })
      );
    } catch (updateErr) {
      console.error('Failed to persist packetaError on order:', updateErr);
    }

    return { ok: false, error: userFriendlyMessage, status: 500 };
  }
}
