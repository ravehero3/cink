import { Order } from '@prisma/client';
import { sendPaymentSuccessEmail } from '@/lib/email';

type PaidOrderDetails = Pick<
  Order,
  | 'orderNumber'
  | 'customerName'
  | 'customerEmail'
  | 'items'
  | 'totalPrice'
  | 'shippingMethod'
  | 'zasilkovnaName'
>;

export async function sendGopayPaymentSuccessEffects(order: PaidOrderDetails): Promise<void> {
  const items = (order.items as any[]) || [];

  try {
    await sendPaymentSuccessEmail({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      items: items.map((item: any) => ({
        name: item.name,
        size: item.size,
        quantity: item.quantity,
        price: item.price,
        image: item.image,
        slug: item.slug,
      })),
      totalPrice: Number(order.totalPrice),
      shippingMethod: order.shippingMethod,
      zasilkovnaName: order.zasilkovnaName || undefined,
    });
  } catch (error) {
    console.error('Failed to send payment success email:', error);
  }

  try {
    const { enrollInTrigger, cancelTriggerEnrollments } = await import('@/lib/journeys');
    await cancelTriggerEnrollments('CART_ABANDONED', order.customerEmail);
    await cancelTriggerEnrollments('ORDER_CREATED', order.customerEmail);
    await enrollInTrigger(
      'ORDER_PAID',
      order.customerEmail,
      {
        orderNumber: order.orderNumber,
        items,
        totalPrice: Number(order.totalPrice),
      },
      order.customerName
    );
  } catch (error) {
    console.error('Failed to enroll post-purchase journey:', error);
  }
}
