import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { createPacketaClient, PacketaAPIError } from '@/lib/packeta-api';
import { sendOrderConfirmationEmail, sendAdminOrderNotificationEmail } from '@/lib/email';
import { validatePromoCode } from '@/lib/promo';
import { calculateShippingCost } from '@/lib/shipping';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

function generateErrorId(): string {
  return `ORD-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function logError(errorId: string, message: string, data?: any): void {
  const timestamp = new Date().toISOString();
  console.error(`[${timestamp}] [${errorId}] ${message}`, data !== undefined ? JSON.stringify(data, null, 2) : '');
}

function logInfo(message: string, data?: any): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [ORDER-CREATE] ${message}`, data !== undefined ? JSON.stringify(data, null, 2) : '');
}

async function generateOrderNumber(): Promise<string> {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2);
  const yearPrefix = `UFO${year}`;

  const yearStart = new Date(now.getFullYear(), 0, 1);

  logInfo('Generating order number', { yearPrefix, yearStart });

  const yearOrdersCount = await withRetry(() => prisma.order.count({
    where: {
      orderNumber: {
        startsWith: yearPrefix,
      },
      createdAt: {
        gte: yearStart,
      },
    },
  }));

  const sequentialNumber = (yearOrdersCount + 1).toString().padStart(3, '0');
  const orderNumber = `${yearPrefix}${sequentialNumber}`;
  logInfo('Order number generated', { orderNumber, yearOrdersCount });
  return orderNumber;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`order-create:ip:${ip}`, 10, 10 * 60 * 1000);
  if (!ipLimit.allowed) {
    return rateLimitResponse(
      'Příliš mnoho pokusů o vytvoření objednávky. Zkuste to prosím za chvíli.',
      ipLimit.retryAfterSeconds
    );
  }

  const errorId = generateErrorId();
  
  try {
    logInfo('Order creation started', { errorId });
    
    // Step 1: Parse request body
    let body: any;
    try {
      body = await request.json();
      logInfo('Request body parsed', { 
        hasItems: !!body?.items,
        itemCount: body?.items?.length || 0,
        hasEmail: !!body?.customerEmail,
        hasName: !!body?.customerName,
        hasPhone: !!body?.customerPhone,
        shippingMethod: body?.shippingMethod,
        totalPrice: body?.totalPrice,
        totalPriceType: typeof body?.totalPrice
      });
    } catch (parseError) {
      logError(errorId, 'Failed to parse request body', parseError);
      return NextResponse.json(
        { error: 'Neplatná data objednávky', errorId },
        { status: 400 }
      );
    }
    
    // Step 2: Get session (optional - user can checkout without login)
    let session;
    try {
      session = await getServerSession(authOptions);
      logInfo('Session retrieved', { userId: session?.user?.id || 'anonymous' });
    } catch (sessionError) {
      logError(errorId, 'Failed to get session (non-critical)', sessionError);
      session = null;
    }

    const {
      items,
      customerEmail,
      customerName,
      customerPhone,
      shippingMethod,
      zasilkovnaId,
      zasilkovnaName,
      pplId,
      pplName,
      shippingStreet,
      shippingCity,
      shippingZip,
      promoCode,
      totalPrice,
      newsletterSubscribed,
    } = body;

    // Step 3: Validate required fields
    if (!items || !Array.isArray(items) || items.length === 0) {
      logError(errorId, 'Validation failed: empty cart', { items });
      return NextResponse.json(
        { error: 'Košík je prázdný', errorId },
        { status: 400 }
      );
    }

    // Validate each item has required shape and integer quantity 1..99
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const qty = Number(item?.quantity);
      if (
        !item?.productId ||
        typeof item.productId !== 'string' ||
        !Number.isInteger(qty) ||
        qty < 1 ||
        qty > 99
      ) {
        logError(errorId, `Validation failed: invalid item at index ${i}`, { item });
        return NextResponse.json(
          { error: 'Neplatná data produktu v košíku', errorId },
          { status: 400 }
        );
      }
    }

    if (!customerEmail || typeof customerEmail !== 'string' || !customerEmail.includes('@')) {
      logError(errorId, 'Validation failed: invalid email', { customerEmail });
      return NextResponse.json(
        { error: 'Vyplňte prosím platný e-mail', errorId },
        { status: 400 }
      );
    }

    if (!customerName || typeof customerName !== 'string' || customerName.trim().length < 2) {
      logError(errorId, 'Validation failed: invalid name', { customerName });
      return NextResponse.json(
        { error: 'Vyplňte prosím platné jméno', errorId },
        { status: 400 }
      );
    }

    if (!customerPhone || typeof customerPhone !== 'string' || customerPhone.length < 9) {
      logError(errorId, 'Validation failed: invalid phone', { customerPhone });
      return NextResponse.json(
        { error: 'Vyplňte prosím platné telefonní číslo', errorId },
        { status: 400 }
      );
    }

    if (shippingMethod === 'zasilkovna' && !zasilkovnaId) {
      logError(errorId, 'Validation failed: missing zasilkovna', { shippingMethod, zasilkovnaId });
      return NextResponse.json(
        { error: 'Vyberte prosím výdejní místo Zásilkovny', errorId },
        { status: 400 }
      );
    }

    if (shippingMethod === 'ppl_address' && (!shippingStreet || !shippingCity || !shippingZip)) {
      logError(errorId, 'Validation failed: missing address for PPL', { shippingMethod, shippingStreet, shippingCity, shippingZip });
      return NextResponse.json(
        { error: 'Vyplňte prosím kompletní doručovací adresu', errorId },
        { status: 400 }
      );
    }

    if (shippingMethod === 'ppl_parcelshop' && !pplId) {
      logError(errorId, 'Validation failed: missing ppl parcelshop', { shippingMethod, pplId });
      return NextResponse.json(
        { error: 'Vyberte prosím výdejní místo PPL ParcelShop', errorId },
        { status: 400 }
      );
    }

    // Step 4: Fetch authoritative product prices & details from DB (NEVER trust client item.price)
    const productIds = Array.from(new Set(items.map((item: any) => String(item.productId))));
    const dbProducts = await withRetry(() =>
      prisma.product.findMany({
        where: {
          id: { in: productIds },
          isVisible: true,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          price: true,
          images: true,
          productImage: true,
          color: true,
          category: true,
          sizes: true,
          isMadeToOrder: true,
        },
      })
    );

    const productMap = new Map(dbProducts.map((p) => [p.id, p]));
    const verifiedItems: any[] = [];

    for (let i = 0; i < items.length; i++) {
      const clientItem = items[i];
      const dbProduct = productMap.get(String(clientItem.productId));
      if (!dbProduct) {
        logError(errorId, 'Product not found or hidden during order creation', {
          productId: clientItem.productId,
        });
        return NextResponse.json(
          { error: 'Některý z produktů v košíku již není dostupný.', errorId },
          { status: 400 }
        );
      }

      const unitPrice = Number(dbProduct.price);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        logError(errorId, 'Invalid product DB price', { productId: dbProduct.id, unitPrice });
        return NextResponse.json(
          { error: 'Neplatná cena produktu.', errorId },
          { status: 400 }
        );
      }

      const quantity = Number(clientItem.quantity);
      const requestedSize = typeof clientItem.size === 'string' && clientItem.size.trim()
        ? clientItem.size.trim()
        : 'ONE_SIZE';

      verifiedItems.push({
        productId: dbProduct.id,
        name: dbProduct.name,
        slug: dbProduct.slug,
        size: requestedSize,
        quantity,
        price: unitPrice,
        image: dbProduct.productImage || dbProduct.images?.[0] || clientItem.image || '',
        color: dbProduct.color,
        category: dbProduct.category,
        isMadeToOrder: dbProduct.isMadeToOrder,
      });
    }

    const numericTotalPrice = Number(totalPrice);
    if (isNaN(numericTotalPrice) || numericTotalPrice <= 0) {
      logError(errorId, 'Validation failed: invalid totalPrice', {
        totalPrice,
        numericTotalPrice,
        type: typeof totalPrice,
      });
      return NextResponse.json(
        { error: 'Neplatná celková cena. Zkuste obnovit stránku a opakovat objednávku.', errorId },
        { status: 400 }
      );
    }

    // Step 5: Compute authoritative subtotal, shipping, and promo discount strictly from DB prices
    const subtotal = verifiedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const expectedShipping = calculateShippingCost(subtotal, shippingMethod);
    let discountAmount = 0;
    let appliedPromoCodeValue: string | null = null;

    if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
      const cleanPromo = promoCode.trim().toUpperCase();
      logInfo('Processing promo code', { promoCode: cleanPromo });
      const result = await validatePromoCode(cleanPromo, subtotal, customerEmail);
      if (result.ok) {
        discountAmount = result.discountAmount;
        appliedPromoCodeValue = result.promo.code;
        logInfo('Promo code validated', { code: appliedPromoCodeValue, discountAmount });
      } else {
        logInfo('Promo code rejected', { code: cleanPromo, error: result.error });
        if (numericTotalPrice < subtotal + expectedShipping - 1) {
          return NextResponse.json(
            { error: `Slevový kód nelze použít: ${result.error}`, errorId },
            { status: 400 }
          );
        }
      }
    }

    const expectedTotalPrice = Math.max(0, subtotal + expectedShipping - discountAmount);
    if (Math.abs(numericTotalPrice - expectedTotalPrice) > 1) {
      logError(errorId, 'Price mismatch between client and server DB prices', {
        numericTotalPrice,
        expectedTotalPrice,
        subtotal,
        expectedShipping,
        discountAmount,
      });
      return NextResponse.json(
        { error: 'Cena objednávky neodpovídá aktuálním cenám produktů. Obnovte prosím košík.', errorId },
        { status: 400 }
      );
    }

    const validatedTotalPrice = expectedTotalPrice;
    if (validatedTotalPrice <= 0) {
      return NextResponse.json(
        { error: 'Neplatná výsledná částka objednávky.', errorId },
        { status: 400 }
      );
    }
    logInfo('Server price validation passed', { subtotal, expectedShipping, discountAmount, validatedTotalPrice });

    // Step 6: Generate order number
    logInfo('Generating order number...');
    let orderNumber: string;
    try {
      orderNumber = await generateOrderNumber();
    } catch (orderNumError) {
      logError(errorId, 'Failed to generate order number', orderNumError);
      return NextResponse.json(
        { error: 'Chyba při generování čísla objednávky. Zkuste to prosím znovu.', errorId },
        { status: 500 }
      );
    }

    // Step 7: Create order in database
    logInfo('Creating order in database', { orderNumber, validatedTotalPrice });
    let order;
    try {
      order = await withRetry(() => prisma.order.create({
        data: {
          orderNumber,
          userId: session?.user?.id || null,
          customerEmail,
          customerName,
          customerPhone,
          items: verifiedItems,
          totalPrice: validatedTotalPrice,
          shippingMethod,
          zasilkovnaId: zasilkovnaId || null,
          zasilkovnaName: zasilkovnaName || null,
          pplId: pplId || null,
          pplName: pplName || null,
          shippingStreet: shippingStreet || null,
          shippingCity: shippingCity || null,
          shippingZip: shippingZip || null,
          status: 'PENDING',
          paymentStatus: 'PENDING',
        },
      }));
      logInfo('Order created successfully', { orderId: order.id, orderNumber: order.orderNumber });

      // Increment promo code usage only after order is safely stored
      if (appliedPromoCodeValue) {
        try {
          await withRetry(() => prisma.promoCode.update({
            where: { code: appliedPromoCodeValue! },
            data: { currentUses: { increment: 1 } },
          }));
          logInfo('Promo code usage incremented', { code: appliedPromoCodeValue });
        } catch (promoIncErr) {
          logError(errorId, 'Failed to increment promo code usage (non-critical)', promoIncErr);
        }
      }

      // Handle Newsletter Subscription
      if (newsletterSubscribed) {
        logInfo('Processing newsletter subscription from checkout', { customerEmail });
        try {
          const emailLower = customerEmail.toLowerCase();
          const existing = await prisma.newsletterSubscriber.findUnique({
            where: { email: emailLower }
          });
          
          if (!existing) {
            await prisma.newsletterSubscriber.create({
              data: { email: emailLower }
            });
            logInfo('Newsletter subscriber created from checkout', { customerEmail });
            
            // Optionally send welcome email
            try {
              const { sendNewsletterWelcomeEmail } = await import('@/lib/email');
              await sendNewsletterWelcomeEmail(emailLower);
            } catch (e) {
              logError(errorId, 'Failed to send welcome email from checkout', e);
            }
          }
        } catch (subError) {
          logError(errorId, 'Failed to handle newsletter subscription during checkout', subError);
        }
      }
    } catch (dbError: any) {
      logError(errorId, 'Database error creating order', {
        message: dbError?.message,
        code: dbError?.code,
        meta: dbError?.meta,
        stack: dbError?.stack
      });
      
      // Provide more specific error messages based on error type
      let userMessage = 'Chyba databáze při vytváření objednávky. Zkuste to prosím znovu.';
      if (dbError?.code === 'P2002') {
        userMessage = 'Objednávka s tímto číslem již existuje. Zkuste to prosím znovu.';
      } else if (dbError?.code === 'P1001' || dbError?.code === 'P1002') {
        userMessage = 'Nepodařilo se připojit k databázi. Zkuste to prosím později.';
      }
      
      return NextResponse.json(
        { error: userMessage, errorId },
        { status: 500 }
      );
    }

    // Step 8: Create Packeta shipment (if using Zásilkovna)
    let packetaPacketId: string | null = null;

    if (shippingMethod === 'zasilkovna' && zasilkovnaId) {
      logInfo('Creating Packeta shipment', { zasilkovnaId, orderNumber });
      try {
        const packetaClient = createPacketaClient();
        
        const totalWeight = verifiedItems.reduce((sum: number, item: any) => {
          return sum + (item.quantity * 0.5);
        }, 0);

        const packet = await packetaClient.createPacket({
          number: orderNumber,
          name: customerName,
          surname: '',
          email: customerEmail,
          phone: customerPhone,
          addressId: zasilkovnaId,
          value: validatedTotalPrice,
          weight: Math.max(totalWeight, 0.5),
          eshop: process.env.PACKETA_ESHOP || 'ufosport.cz',
        });

        packetaPacketId = packet.id;

        await withRetry(() => prisma.order.update({
          where: { id: order.id },
          data: {
            packetaPacketId: packet.id,
            trackingNumber: packet.barcode,
            packetaError: null,
          },
        }));

        logInfo('Packeta packet created', { packetId: packet.id, barcode: packet.barcode });
      } catch (error) {
        let userFriendlyMessage = 'Chyba při komunikaci se Zásilkovnou. Zkuste to prosím znovu.';
        
        if (error instanceof PacketaAPIError) {
          userFriendlyMessage = error.userFriendlyMessage;
          logError(errorId, 'Packeta API error (non-critical)', { 
            technicalMessage: error.message, 
            errorCode: error.errorCode,
            userFriendlyMessage: error.userFriendlyMessage,
            detail: error.detail 
          });
        } else if (error instanceof Error) {
          if (error.message.includes('Packeta API password not configured')) {
            userFriendlyMessage = 'Zásilkovna API heslo není správně nakonfigurováno. Kontaktujte podporu.';
          }
          logError(errorId, 'Packeta error (non-critical)', { message: error.message });
        }

        try {
          await withRetry(() => prisma.order.update({
            where: { id: order.id },
            data: {
              packetaError: userFriendlyMessage,
            },
          }));
        } catch (updateError) {
          logError(errorId, 'Failed to update order with Packeta error', updateError);
        }
      }
    }

    // Step 9: Send order confirmation email
    logInfo('Sending order confirmation email', { customerEmail, orderNumber });
    const orderEmailData = {
      orderNumber: order.orderNumber,
      customerName,
      customerEmail,
      customerPhone,
      items: verifiedItems.map((item: any) => ({
        name: item.name,
        size: item.size,
        quantity: item.quantity,
        price: item.price,
        image: item.image,
        slug: item.slug,
        isMadeToOrder: item.isMadeToOrder,
      })),
      totalPrice: validatedTotalPrice,
      shippingMethod,
      zasilkovnaName: zasilkovnaName || undefined,
      pplName: pplName || undefined,
      shippingStreet: shippingStreet || undefined,
      shippingCity: shippingCity || undefined,
      shippingZip: shippingZip || undefined,
      createdAt: order.createdAt,
    };

    try {
      await sendOrderConfirmationEmail(orderEmailData);
      logInfo('Order confirmation email sent', { orderNumber });
    } catch (emailError) {
      logError(errorId, 'Failed to send order confirmation email (non-critical)', emailError);
    }

    // Step 9b: Send admin notification email
    logInfo('Sending admin order notification email', { orderNumber });
    try {
      await sendAdminOrderNotificationEmail(orderEmailData);
      logInfo('Admin order notification email sent', { orderNumber });
    } catch (emailError) {
      logError(errorId, 'Failed to send admin order notification email (non-critical)', emailError);
    }

    try {
      const { enrollInTrigger, cancelTriggerEnrollments } = await import('@/lib/journeys');
      await cancelTriggerEnrollments('CART_ABANDONED', customerEmail);
      await enrollInTrigger('ORDER_CREATED', customerEmail, {
        orderNumber: order.orderNumber,
        items: orderEmailData.items,
        totalPrice: validatedTotalPrice,
      }, customerName);
    } catch (journeyError) {
      logError(errorId, 'Failed to enroll payment-reminder journey (non-critical)', journeyError);
    }

    // Step 10: Return success response
    logInfo('Order creation completed successfully', { 
      orderId: order.id, 
      orderNumber: order.orderNumber,
      packetaPacketId 
    });

    return NextResponse.json(
      {
        success: true,
        orderId: order.id,
        orderNumber: order.orderNumber,
        securityToken: order.securityToken,
        packetaPacketId,
        message: 'Objednávka byla úspěšně vytvořena',
      },
      { status: 201 }
    );
  } catch (error: any) {
    // Catch-all error handler for unexpected errors
    logError(errorId, 'Unexpected error in order creation', {
      type: error?.constructor?.name,
      message: error?.message,
      code: error?.code,
      meta: error?.meta,
      stack: error?.stack
    });
    
    return NextResponse.json(
      { 
        error: 'Došlo k neočekávané chybě při vytváření objednávky. Zkuste to prosím znovu.',
        errorId
      },
      { status: 500 }
    );
  }
}
