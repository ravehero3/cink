'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Titlebar from '@/components/Titlebar';
import {
  analyzeCartComposition,
  getMadeToOrderDeliveryEstimate,
  MADE_TO_ORDER_DEFAULTS,
} from '@/lib/made-to-order';

interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  items: any[];
  totalPrice: number;
  paymentStatus: string;
  status: string;
  shippingCountry?: string | null;
  zasilkovnaName: string;
  createdAt: string;
}

function OrderConfirmationContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const orderNumber = params.orderNumber as string;
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchOrder = async () => {
      try {
        const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
        const response = await fetch(`/api/orders/${orderNumber}${tokenParam}`);
        if (!response.ok) {
          throw new Error('Objednávka nenalezena');
        }
        const data = await response.json();
        setOrder(data);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderNumber]);

  if (loading) {
    return (
      <>
        <Titlebar title="POTVRZENÍ OBJEDNÁVKY" />
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-body">Načítám objednávku...</p>
        </div>
      </>
    );
  }

  if (error || !order) {
    return (
      <>
        <Titlebar title="OBJEDNÁVKA" />
        <div className="min-h-screen flex items-center justify-center">
          <div className="max-w-2xl mx-auto px-8">
            <div className="border border-black p-8 bg-white text-center">
              <p className="text-body mb-6">Objednávka nebyla nalezena. Zkontrolujte prosím svůj email nebo se podívejte na svůj účet.</p>
              <div className="space-y-3">
                <Link
                  href="/ucet"
                  className="block w-full bg-black text-white text-center text-body uppercase py-3 border border-black hover:bg-white hover:text-black transition-colors"
                >
                  PŘEJÍT NA MŮJ ÚČET
                </Link>
                <Link 
                  href="/" 
                  className="block w-full bg-white text-black text-center text-body uppercase py-3 border border-black hover:bg-black hover:text-white transition-colors"
                >
                  ZPĚT NA HLAVNÍ STRÁNKU
                </Link>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  const isPaid = order.paymentStatus === 'PAID';
  const isPending = order.paymentStatus === 'PENDING';
  const isFailed = order.paymentStatus === 'FAILED';

  return (
    <>
      <Titlebar title="POTVRZENÍ OBJEDNÁVKY" />
      
      <div className="max-w-2xl mx-auto px-8 py-16">
        <div className="border border-black p-8 bg-white">
          <h1 className="text-title font-bold text-center mb-8">
            {isPaid ? 'DĚKUJEME ZA OBJEDNÁVKU!' : 'PŘIPRAVUJEME VAŠÍ OBJEDNÁVKU'}
          </h1>

          <div className="text-center mb-8">
            <p className="text-body mb-2">Vaše objednávka</p>
            <p className="text-header font-bold">#{order.orderNumber}</p>
            <p className="text-body mt-1">byla úspěšně vytvořena.</p>
          </div>

          <div className="border-t border-b border-black py-4 mb-6">
            <div className="flex justify-between items-center">
              <span className="text-body">Platba:</span>
              <span className="text-body font-bold">
                {isPaid ? '✓ Zaplaceno' : isFailed ? '✗ Platba nebyla dokončena' : '⏳ Čeká na platbu'}
              </span>
            </div>
          </div>

          {(() => {
            const comp = analyzeCartComposition(order.items || []);
            if (!comp.hasMadeToOrder) return null;
            const est = getMadeToOrderDeliveryEstimate(
              undefined,
              order.createdAt ? new Date(order.createdAt) : new Date()
            );
            return (
              <div className="border border-black p-4 mb-6 text-sm leading-relaxed">
                <p className="font-bold uppercase mb-1">
                  Výroba na objednávku · Odhadované doručení: {est.formatted}
                </p>
                <p>
                  {comp.isMixed
                    ? `Vaše objednávka obsahuje kousky na objednávku i skladem. Celou zásilku odešleme společně v jednom balíku po dokončení výroby (do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů).`
                    : `Vaše objednávka se vyrábí na zakázku. Odeslání do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů.`}
                  {est.isAfterChristmas ? ' Doručení po Vánocích.' : ''}
                </p>
              </div>
            );
          })()}

          {(isPending || isFailed) && (
            <div className="bg-yellow-50 border border-black p-4 mb-6 text-center">
              <p className="text-body font-bold mb-2">Platba nebyla dokončena</p>
              <p className="text-body text-sm mb-4">Chcete-li dokončit nákup, podívejte se na svůj účet a dokončete platbu.</p>
            </div>
          )}

          <div className="text-body text-center mb-8">
            <p className="mb-2">Na email jsme vám zaslali</p>
            <p className="mb-2">potvrzení objednávky.</p>
          </div>

          {isPaid && (
            <div className="border-t border-black pt-6 mb-8">
              <p className="text-body font-bold mb-4">Co se stane dál?</p>
              <ol className="text-body space-y-2 list-decimal list-inside">
                <li>Připravíme vaši zásilku</li>
                <li>Odešleme na Zásilkovnu</li>
                <li>Obdržíte SMS s kódem pro vyzvednutí</li>
              </ol>
            </div>
          )}

          {order.zasilkovnaName && (
            <div className="border-t border-black pt-6 mb-8">
              <p className="text-body font-bold mb-2">
                Výdejní místo{order.shippingCountry === 'SK' ? ' (Slovensko)' : ''}:
              </p>
              <p className="text-body">{order.zasilkovnaName}</p>
            </div>
          )}

          <div className="border-t border-black pt-6 space-y-3">
            <Link
              href={`/ucet`}
              className="block w-full bg-black text-white text-center text-body uppercase py-3 border border-black hover:bg-white hover:text-black transition-colors"
            >
              {isPending ? 'DOKONČIT PLATBU' : 'SLEDOVAT OBJEDNÁVKU'}
            </Link>

            <Link
              href="/"
              className="block w-full bg-white text-black text-center text-body uppercase py-3 border border-black hover:bg-black hover:text-white transition-colors"
            >
              POKRAČOVAT V NÁKUPU
            </Link>
          </div>

          <div className="mt-8 text-center border-t border-black pt-4">
            <p className="text-[12px]">Máte otázky?</p>
            <p className="text-[12px]">Kontaktujte nás na info@ufosport.cz</p>
          </div>
        </div>
      </div>
    </>
  );
}

export default function OrderConfirmationPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><p className="text-body">Načítám objednávku...</p></div>}>
      <OrderConfirmationContent />
    </Suspense>
  );
}
