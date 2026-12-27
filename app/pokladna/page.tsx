'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSession, signIn } from 'next-auth/react';
import { useCartStore, useCartHydration } from '@/lib/cart-store';
import {
  calculateShippingCost,
  getAmountToFreeShipping,
  type ShippingCountry,
} from '@/lib/shipping';
import AnimatedButton from '@/components/AnimatedButton';
import {
  analyzeCartComposition,
  getMadeToOrderDeliveryEstimate,
  isMadeToOrderProduct,
  MADE_TO_ORDER_DEFAULTS,
} from '@/lib/made-to-order';

export default function CheckoutPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const { items, getTotal, clearCart } = useCartStore();
  const hasHydrated = useCartHydration();
  const isNavigatingToPayment = useRef(false);

  const [step, setStep] = useState(1);
  const [reached, setReached] = useState(1);
  const [loading, setLoading] = useState(false);
  const [hasGoogleProvider, setHasGoogleProvider] = useState(false);

  useEffect(() => {
    fetch('/api/auth/providers')
      .then(res => res.json())
      .then(providers => {
        setHasGoogleProvider('google' in providers);
      })
      .catch(() => setHasGoogleProvider(false));
  }, []);

  const handleGoogleLogin = () => {
    signIn('google', { callbackUrl: '/pokladna' });
  };

  const [formData, setFormData] = useState({
    email: session?.user?.email || '',
    name: '',
    phone: '',
    prefix: '+420',
    shippingCountry: 'CZ' as ShippingCountry,
    shippingMethod: 'ppl_parcelshop',
    zasilkovnaId: '',
    zasilkovnaName: '',
    pplId: '',
    pplName: '',
    shippingStreet: '',
    shippingCity: '',
    shippingZip: '',
    promoCode: '',
    newsletterSubscribed: true,
    termsAccepted: false,
  });

  const [discount, setDiscount] = useState(0);
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoSuccess, setPromoSuccess] = useState('');
  const [termsError, setTermsError] = useState('');
  const [isPplModalOpen, setIsPplModalOpen] = useState(false);
  const [pplMapStatus, setPplMapStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [pplReloadKey, setPplReloadKey] = useState(0);
  const pplMapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isNavigatingToPayment.current) return;
    if (hasHydrated && items.length === 0) {
      router.push('/kosik');
    }
  }, [items, router, hasHydrated]);

  useEffect(() => {
    if (session?.user?.email) {
      setFormData(prev => ({ ...prev, email: session.user.email || '' }));
    }
  }, [session?.user?.email]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (formData.email && formData.email.includes('@') && items.length > 0) {
        try {
          await fetch('/api/abandoned-cart/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: formData.email,
              items: items
            })
          });
        } catch (error) {
          console.error('Error tracking abandoned cart:', error);
        }
      }
    }, 2000);

    return () => clearTimeout(timer);
  }, [formData.email, items]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let checkCount = 0;
    const checkInterval = setInterval(() => {
      checkCount++;
      if ((window as any).Packeta?.Widget?.pick) {
        clearInterval(checkInterval);
      } else if (checkCount > 100) {
        clearInterval(checkInterval);
      }
    }, 100);
    return () => clearInterval(checkInterval);
  }, []);

  useEffect(() => {
    const handlePplSelect = (event: any) => {
      const point = event.detail;
      if (point) {
        const addressParts = [point.street, point.city].filter(Boolean).join(' ');
        setFormData(prev => ({
          ...prev,
          pplId: String(point.code || point.id || ''),
          pplName: point.name
            ? `${point.name}, ${point.address || addressParts}`
            : (point.address || addressParts || String(point.code || 'PPL výdejní místo')),
        }));
        setIsPplModalOpen(false);
      }
    };

    document.addEventListener('ppl-parcelshop-map', handlePplSelect);
    return () => document.removeEventListener('ppl-parcelshop-map', handlePplSelect);
  }, []);

  useEffect(() => {
    if (!isPplModalOpen) {
      setPplMapStatus('idle');
      return;
    }

    const container = pplMapRef.current;
    if (!container) return;

    setPplMapStatus('loading');
    container.innerHTML = '';

    if (!document.getElementById('ppl-widget-css')) {
      const pplStyle = document.createElement('link');
      pplStyle.id = 'ppl-widget-css';
      pplStyle.rel = 'stylesheet';
      pplStyle.href = 'https://www.ppl.cz/sources/map/main.css';
      document.head.appendChild(pplStyle);
    }

    const observer = new MutationObserver(() => {
      if (container.children.length > 0) {
        setPplMapStatus('ready');
      }
    });
    observer.observe(container, { childList: true });

    const existingScript = document.getElementById('ppl-widget-script');
    if (existingScript) {
      existingScript.remove();
    }

    const pplScript = document.createElement('script');
    pplScript.id = 'ppl-widget-script';
    pplScript.src = `https://www.ppl.cz/sources/map/main.js?v=${Date.now()}`;
    pplScript.async = true;
    pplScript.onerror = () => setPplMapStatus('error');
    document.head.appendChild(pplScript);

    const timeout = setTimeout(() => {
      if (container.children.length === 0) {
        setPplMapStatus('error');
      }
    }, 15000);

    return () => {
      observer.disconnect();
      clearTimeout(timeout);
    };
  }, [isPplModalOpen, pplReloadKey]);

  const rawSubtotal = getTotal();
  const subtotal = typeof rawSubtotal === 'number' && !isNaN(rawSubtotal) ? rawSubtotal : 0;
  const shippingCost = calculateShippingCost(subtotal, formData.shippingMethod, formData.shippingCountry);
  const amountToFreeShipping = getAmountToFreeShipping(subtotal);
  const safeDiscount = typeof discount === 'number' && !isNaN(discount) ? discount : 0;
  const total = Math.max(0, subtotal + shippingCost - safeDiscount);

  const validateCheckoutPromo = async (
    rawCode: string,
    orderSubtotal: number,
    customerEmail: string,
    options?: { showLoading?: boolean; previewIfNoEmail?: boolean }
  ) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean || orderSubtotal <= 0) return false;

    if (options?.showLoading) setLoading(true);
    setPromoError('');
    setPromoSuccess('');

    try {
      const response = await fetch('/api/promo-codes/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: clean,
          orderAmount: orderSubtotal,
          email: customerEmail.trim() || undefined,
          preview: Boolean(options?.previewIfNoEmail && !customerEmail.trim()),
        }),
      });

      const data = await response.json();

      if (response.ok && data.valid) {
        const confirmed = data.code || clean;
        setDiscount(data.discountAmount);
        setAppliedPromoCode(confirmed);
        setFormData(prev => ({ ...prev, promoCode: confirmed }));
        setPromoSuccess(
          data.requiresEmailVerification
            ? `Sleva ${data.discountAmount} Kč připravena (ověří se podle e-mailu)`
            : data.message || `Sleva ${data.discountAmount} Kč byla použita`
        );
        return true;
      } else {
        setDiscount(0);
        setAppliedPromoCode('');
        setPromoError(data.error || 'Neplatný promo kód');
        return false;
      }
    } catch {
      setDiscount(0);
      setAppliedPromoCode('');
      setPromoError('Chyba při ověřování promo kódu');
      return false;
    } finally {
      if (options?.showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !hasHydrated) return;
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get('promo') || params.get('kod');
    const savedCode = sessionStorage.getItem('ufo_promo_code');
    const initialCode = (urlCode || savedCode || '').trim().toUpperCase();
    if (initialCode) {
      const orderSubtotal = getTotal();
      const initialEmail = formData.email || session?.user?.email || '';
      setFormData(prev => ({ ...prev, promoCode: initialCode }));
      if (orderSubtotal > 0) {
        validateCheckoutPromo(initialCode, orderSubtotal, initialEmail, {
          previewIfNoEmail: !initialEmail,
        });
      }
    }
  }, [hasHydrated]);

  // Re-validate applied promo when subtotal or customer email changes
  useEffect(() => {
    if (!hasHydrated || !appliedPromoCode || subtotal <= 0) return;
    const timer = setTimeout(() => {
      validateCheckoutPromo(appliedPromoCode, subtotal, formData.email, {
        previewIfNoEmail: !formData.email.trim(),
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [subtotal, formData.email]);

  const goToStep = (newStep: number) => {
    if (newStep <= reached) {
      setStep(newStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const validateEmail = () => {
    const emailRegex = /^\S+@\S+\.\S+$/;
    return formData.email && emailRegex.test(formData.email);
  };

  const validateContact = () => {
    return formData.name && formData.phone;
  };

  const nextStep = (nextNum: number) => {
    if (nextNum === 2 && !validateEmail()) {
      alert('Zadejte platný e-mail');
      return;
    }
    if (nextNum === 3) {
      if (!validateContact()) {
        alert('Vyplňte jméno a telefonní číslo');
        return;
      }
      if (formData.shippingMethod === 'zasilkovna' && !formData.zasilkovnaId) {
        alert('Vyberte výdejní místo Zásilkovny');
        return;
      }
      if (formData.shippingMethod === 'ppl_parcelshop' && !formData.pplId) {
        alert('Vyberte výdejní místo PPL');
        return;
      }
    }
    setReached(Math.max(reached, nextNum));
    setStep(nextNum);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApplyPromo = async () => {
    if (!formData.promoCode.trim()) return;
    await validateCheckoutPromo(formData.promoCode, subtotal, formData.email, {
      showLoading: true,
      previewIfNoEmail: !formData.email.trim(),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateEmail() || !validateContact()) {
      alert('Vyplňte všechny povinné údaje');
      return;
    }

    if (formData.shippingMethod === 'zasilkovna' && !formData.zasilkovnaId) {
      alert('Vyberte výdejní místo Zásilkovny');
      return;
    }

    if (formData.shippingMethod === 'ppl_parcelshop' && !formData.pplId) {
      alert('Vyberte výdejní místo PPL');
      return;
    }

    if (!formData.termsAccepted) {
      setTermsError('Pro odeslání objednávky musíte souhlasit s Obchodními podmínkami.');
      alert('Pro odeslání objednávky musíte vyjádřit souhlas s Obchodními podmínkami.');
      return;
    }

    setLoading(true);

    try {
      const finalTotal = Number(total);
      if (isNaN(finalTotal) || finalTotal <= 0) {
        alert('Chyba při výpočtu ceny. Zkuste obnovit stránku.');
        setLoading(false);
        return;
      }

      const orderItems = items.map(item => ({
        ...item,
        price: Number(item.price),
        quantity: Number(item.quantity)
      }));

      const orderResponse = await fetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: orderItems,
          customerEmail: formData.email,
          customerName: formData.name,
          customerPhone: formData.prefix + ' ' + formData.phone,
          shippingCountry: formData.shippingCountry,
          shippingMethod: formData.shippingMethod,
          zasilkovnaId: formData.zasilkovnaId,
          zasilkovnaName: formData.zasilkovnaName,
          pplId: formData.pplId,
          pplName: formData.pplName,
          promoCode: appliedPromoCode,
          totalPrice: finalTotal,
          newsletterSubscribed: formData.newsletterSubscribed,
        }),
      });

      const orderData = await orderResponse.json();

      if (!orderResponse.ok) {
        alert(orderData.error || 'Chyba při vytváření objednávky');
        setLoading(false);
        return;
      }

      isNavigatingToPayment.current = true;
      try {
        sessionStorage.removeItem('ufo_promo_code');
        window.dispatchEvent(new Event('check-live-offer'));
      } catch {
        // ignore storage errors
      }
      clearCart();
      window.location.href = `/platba?order=${orderData.orderNumber}&token=${orderData.securityToken}`;
    } catch (error) {
      alert('Došlo k chybě. Zkuste to prosím znovu.');
      setLoading(false);
    }
  };

  const openZasilkovnaWidget = () => {
    if (typeof window === 'undefined') return;

    let retries = 0;
    const maxRetries = 20;

    const openWidget = () => {
      if ((window as any).Packeta?.Widget?.pick) {
        try {
          (window as any).Packeta.Widget.pick(process.env.NEXT_PUBLIC_ZASILKOVNA_API_KEY || 'demo', (point: any) => {
            if (point) {
              setFormData(prev => ({
                ...prev,
                zasilkovnaId: point.id,
                zasilkovnaName: `${point.name}, ${point.street}, ${point.zip} ${point.place}`,
              }));
            }
          }, {
            country: formData.shippingCountry === 'SK' ? 'sk' : 'cz',
            language: 'cs',
          });
        } catch (err) {
          console.error('Error opening widget:', err);
        }
      } else {
        retries++;
        if (retries < maxRetries) {
          setTimeout(openWidget, 50);
        }
      }
    };

    openWidget();
  };

  if (!hasHydrated) {
    return (
      <div style={{ minHeight: '100vh', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '13px' }}>Načítám...</p>
      </div>
    );
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <div style={{ minHeight: '100vh', background: '#fff', display: 'flex', flexDirection: 'column' }}>
      <style>{`
        @media (min-width: 1024px) {
          .checkout-grid {
            display: grid !important;
            grid-template-columns: 1fr 33% !important;
          }
          .checkout-aside {
            border-left: 1px solid #000 !important;
            border-top: none !important;
            margin-top: 0 !important;
          }
          .checkout-main {
            border-right: 1px solid #000 !important;
          }
        }
        .pill {
          font-family: var(--font-reg, "BB-Regular", "Helvetica Neue", Helvetica, Arial, sans-serif);
          display: inline-flex;
          align-items: center;
          gap: 8px;
          background: #000;
          color: #fff;
          border: 1px solid rgba(255, 255, 255, 0.85);
          border-radius: 2px;
          padding: 12px 22px;
          font-size: 14px;
          font-weight: 500;
          line-height: 1;
          white-space: nowrap;
          cursor: pointer;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
          transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1),
                      background 0.25s ease,
                      color 0.25s ease,
                      border-color 0.25s ease,
                      box-shadow 0.25s ease;
        }
        .pill:hover {
          background: #fff;
          color: #000;
          border-color: #000;
          transform: scale(1.15);
          box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35);
        }
        .pill:active {
          transform: scale(1.03);
        }
        .pill:focus-visible {
          outline: 2px solid #000;
          outline-offset: 3px;
        }
        @media (max-width: 440px) {
          .pill {
            font-size: 12px;
            padding: 10px 14px;
            white-space: normal;
            text-align: center;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pill {
            transition: none;
          }
        }
      `}</style>


      {/* Main Layout */}
      <div className="checkout-grid" style={{
        display: 'grid',
        gridTemplateColumns: '1fr',
        minHeight: 'calc(100vh - 42px)',
        maxWidth: '100%'
      }}>
        {/* Left Column - Form */}
        <main className="checkout-main" style={{
          padding: '24px 16px 80px',
          display: 'flex',
          justifyContent: 'center',
          borderRight: 'none'
        }}>
          <form style={{ width: '100%', maxWidth: '416px' }} onSubmit={handleSubmit}>
            {/* Stepper */}
            <nav style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: '36px',
              gap: '8px'
            }}>
              {[1, 2, 3].map(num => (
                <button
                  key={num}
                  type="button"
                  onClick={() => goToStep(num)}
                  disabled={num > reached}
                  style={{
                    background: 'none',
                    border: '0',
                    fontSize: '11px',
                    textTransform: 'uppercase',
                    letterSpacing: '.03em',
                    color: num === step ? '#000' : num < step ? '#000' : '#8a8a8a',
                    padding: '0 0 3px',
                    fontWeight: 400,
                    borderBottom: num === step ? '1px solid #000' : num < step ? '1px solid #000' : '1px solid transparent',
                    cursor: num > reached ? 'default' : 'pointer',
                    flex: '0 0 auto',
                    textAlign: 'left',
                    fontFamily: '"Helvetica Neue Condensed Bold", "Arial Narrow", Impact, sans-serif',
                    fontStretch: 'condensed',
                    marginRight: '16px'
                  }}
                >
                  {num}. {num === 1 ? 'EMAIL' : num === 2 ? 'DOPRAVA' : 'PLATBA'}
                </button>
              ))}
            </nav>

            {/* Step 1: Email */}
            {step === 1 && (
              <section>
                <p style={{ textAlign: 'center', marginBottom: '28px', fontSize: '13px' }}>
                  Zadejte svůj e-mail a pokračujte v objednávce. Účet si můžete vytvořit později.
                </p>

                <div style={{ marginBottom: '22px' }}>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    style={{
                      width: '100%',
                      height: '36px',
                      border: '1px solid #000',
                      borderRadius: '4px',
                      padding: '0 12px',
                      font: 'inherit',
                      fontSize: '13px',
                      background: '#fff',
                      color: '#000',
                      outline: 'none'
                    }}
                  />
                </div>

                <label style={{
                  display: 'flex',
                  gap: '10px',
                  alignItems: 'center',
                  cursor: 'pointer',
                  margin: '6px 0 28px'
                }}>
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <input
                      type="checkbox"
                      checked={formData.newsletterSubscribed}
                      onChange={(e) => setFormData({ ...formData, newsletterSubscribed: e.target.checked })}
                      style={{ position: 'absolute', opacity: 0, width: '100%', height: '100%', margin: 0, cursor: 'pointer', zIndex: 1 }}
                    />
                    <div style={{
                      width: '14px',
                      height: '14px',
                      border: '1px solid #000',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: formData.newsletterSubscribed ? '#000' : '#fff',
                      transition: 'background 0.15s ease'
                    }}>
                      {formData.newsletterSubscribed && (
                        <svg width="9" height="7" viewBox="0 0 9 7" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 3.5L3.5 6L8 1" />
                        </svg>
                      )}
                    </div>
                  </div>
                  <span style={{
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '11px',
                    fontWeight: 400,
                    color: '#000',
                    letterSpacing: '0.02em',
                    lineHeight: '1.4'
                  }}>Chci dostávat informace o novinkách, slevách a akcích e-mailem.</span>
                </label>

                {/* Continue Button */}
                <button
                  type="button"
                  onClick={() => nextStep(2)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '100%',
                    height: '40px',
                    borderRadius: '4px',
                    border: '1px solid #000',
                    fontSize: '13px',
                    textTransform: 'uppercase',
                    letterSpacing: '.06em',
                    textDecoration: 'none',
                    background: '#000',
                    color: '#fff',
                    cursor: 'pointer',
                    fontWeight: 300,
                    marginBottom: '12px'
                  }}
                >
                  Pokračovat v objednávce
                </button>

                {/* NEBO Divider */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  margin: '20px 0',
                  fontSize: '12px',
                  textTransform: 'uppercase'
                }}>
                  <div style={{ flex: 1, height: '1px', background: '#d9d9d9' }}></div>
                  <span style={{ color: '#999', fontWeight: 400 }}>NEBO</span>
                  <div style={{ flex: 1, height: '1px', background: '#d9d9d9' }}></div>
                </div>

                {/* Google Button - OAuth Sign In */}
                {hasGoogleProvider && (
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px solid #000',
                      backgroundColor: '#fff',
                      color: '#000',
                      gap: '8px',
                      width: '100%',
                      fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '13px',
                      padding: '11.8px 25.6px',
                      borderRadius: '4px',
                      letterSpacing: '0.05em',
                      textDecoration: 'none',
                      transition: 'all 0.3s',
                      cursor: 'pointer'
                    }}
                    onMouseEnter={(e) => {
                      (e.target as HTMLElement).style.backgroundColor = '#000';
                      (e.target as HTMLElement).style.color = '#fff';
                    }}
                    onMouseLeave={(e) => {
                      (e.target as HTMLElement).style.backgroundColor = '#fff';
                      (e.target as HTMLElement).style.color = '#000';
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                      <path fill="currentColor" d="M43.611,20.083H42V20H24v8h11.303c-1.649,4.657-6.08,8-11.303,8c-6.627,0-12-5.373-12-12c0-6.627,5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24c0,11.045,8.955,20,20,20c11.045,0,20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z" />
                    </svg>
                    PŘIHLÁSIT SE PŘES GOOGLE
                  </button>
                )}
              </section>
            )}

            {/* Step 2: Shipping & Contact */}
            {step === 2 && (
              <section>
                <div style={{
                  textAlign: 'center',
                  fontSize: '13px',
                  lineHeight: '1.9',
                  marginBottom: '28px'
                }}>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '.04em',
                    display: 'block',
                    lineHeight: '1.4',
                    color: '#000'
                  }}>
                    E-mail
                  </span>
                  <span style={{ color: '#8a8a8a' }}>{formData.email}</span>
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    style={{
                      background: 'none',
                      border: 'none',
                      textDecoration: 'underline',
                      cursor: 'pointer',
                      marginLeft: '2px',
                      color: '#000',
                      fontSize: '13px'
                    }}
                  >
                    Upravit
                  </button>
                </div>

                <h2 style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '.04em',
                  margin: '36px 0 12px'
                }}>
                  Doprava
                </h2>
                <p style={{ color: '#8a8a8a', fontSize: '12px', marginBottom: '16px' }}>
                  Doručení zboží může trvat několik pracovních dnů v závislosti na zvolené službě.
                </p>

                {/* Country Selector (CZ / SK) */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: '#8a8a8a',
                    marginBottom: '6px'
                  }}>
                    Země doručení *
                  </div>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    overflow: 'hidden'
                  }}>
                    {([
                      { code: 'CZ' as ShippingCountry, label: 'Česká republika' },
                      { code: 'SK' as ShippingCountry, label: 'Slovensko' },
                    ]).map((opt, idx) => {
                      const active = formData.shippingCountry === opt.code;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => {
                            if (formData.shippingCountry === opt.code) return;
                            setFormData(prev => ({
                              ...prev,
                              shippingCountry: opt.code,
                              shippingMethod: opt.code === 'SK' ? 'zasilkovna' : prev.shippingMethod,
                              zasilkovnaId: '',
                              zasilkovnaName: '',
                              pplId: '',
                              pplName: '',
                              prefix:
                                opt.code === 'SK' && prev.prefix === '+420'
                                  ? '+421'
                                  : opt.code === 'CZ' && prev.prefix === '+421'
                                    ? '+420'
                                    : prev.prefix,
                            }));
                          }}
                          style={{
                            height: '38px',
                            border: 'none',
                            borderLeft: idx > 0 ? '1px solid #000' : 'none',
                            background: active ? '#000' : '#fff',
                            color: active ? '#fff' : '#000',
                            fontFamily: 'inherit',
                            fontSize: '12px',
                            fontWeight: active ? 600 : 400,
                            textTransform: 'uppercase',
                            letterSpacing: '.04em',
                            cursor: 'pointer'
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shipping Options */}
                <div style={{ border: '1px solid #000', borderRadius: '4px', overflow: 'hidden', marginBottom: '24px' }}>
                  {/* Zasilkovna */}
                  <label style={{ display: 'block', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 12px' }}>
                      <div style={{
                        flex: '0 0 14px',
                        height: '14px',
                        border: '1px solid #000',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                        {formData.shippingMethod === 'zasilkovna' && (
                          <div style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: '#000'
                          }} />
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 500, display: 'block' }}>
                          {formData.shippingCountry === 'SK' ? 'Zásilkovna / Z-Box (SK)' : 'Zásilkovna'}
                        </div>
                        <div style={{ display: 'block', color: '#8a8a8a', fontSize: '11px' }}>
                          {formData.shippingCountry === 'SK'
                            ? 'Doručení na výdejní místo nebo do Z-Boxu na Slovensku'
                            : 'Doručení na výdejní místo'}
                        </div>
                      </div>
                      <div style={{ whiteSpace: 'nowrap' }}>
                        {calculateShippingCost(subtotal, 'zasilkovna', formData.shippingCountry) === 0
                          ? 'Zdarma'
                          : calculateShippingCost(subtotal, 'zasilkovna', formData.shippingCountry) + ' Kč'}
                      </div>
                    </div>
                    <input
                      type="radio"
                      name="shipping"
                      value="zasilkovna"
                      checked={formData.shippingMethod === 'zasilkovna'}
                      onChange={(e) => setFormData({ ...formData, shippingMethod: e.target.value })}
                      style={{ position: 'absolute', opacity: 0 }}
                    />
                    {formData.shippingMethod === 'zasilkovna' && (
                      <div style={{ padding: '0 12px 12px', minHeight: '60px', display: 'flex', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={openZasilkovnaWidget}
                          style={{
                            width: '100%',
                            minHeight: '36px',
                            height: 'auto',
                            border: '1px solid #000',
                            borderRadius: '4px',
                            padding: '8px 12px',
                            fontSize: '11px',
                            textTransform: 'uppercase',
                            letterSpacing: '.06em',
                            background: '#fff',
                            color: '#000',
                            cursor: 'pointer',
                            fontWeight: 400,
                            lineHeight: '1.4',
                            whiteSpace: 'normal',
                            wordWrap: 'break-word'
                          }}
                        >
                          {formData.zasilkovnaName
                            ? `Změnit: ${formData.zasilkovnaName}`
                            : formData.shippingCountry === 'SK'
                              ? 'Vybrat výdejní místo / Z-Box (SK)'
                              : 'Vybrat výdejní místo'}
                        </button>
                      </div>
                    )}
                  </label>

                  {/* PPL ParcelShop (CZ only) */}
                  {formData.shippingCountry === 'CZ' && (
                  <label style={{ display: 'block', borderTop: '1px solid #000', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 12px' }}>
                      <div style={{
                        flex: '0 0 14px',
                        height: '14px',
                        border: '1px solid #000',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                        {formData.shippingMethod === 'ppl_parcelshop' && (
                          <div style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: '#000'
                          }} />
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 500, display: 'block' }}>PPL ParcelShop</div>
                        <div style={{ display: 'block', color: '#8a8a8a', fontSize: '11px' }}>Vyzvednutí na výdejním místě PPL</div>
                      </div>
                      <div style={{ whiteSpace: 'nowrap' }}>
                        {calculateShippingCost(subtotal, 'ppl_parcelshop', 'CZ') === 0 ? 'Zdarma' : calculateShippingCost(subtotal, 'ppl_parcelshop', 'CZ') + ' Kč'}
                      </div>
                    </div>
                    <input
                      type="radio"
                      name="shipping"
                      value="ppl_parcelshop"
                      checked={formData.shippingMethod === 'ppl_parcelshop'}
                      onChange={(e) => setFormData({ ...formData, shippingMethod: e.target.value })}
                      style={{ position: 'absolute', opacity: 0 }}
                    />
                    {formData.shippingMethod === 'ppl_parcelshop' && (
                      <div style={{ padding: '0 12px 12px', minHeight: '60px', display: 'flex', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setIsPplModalOpen(true)}
                          style={{
                            width: '100%',
                            height: '36px',
                            border: '1px solid #000',
                            borderRadius: '4px',
                            padding: '0',
                            fontSize: '11px',
                            textTransform: 'uppercase',
                            letterSpacing: '.06em',
                            background: '#fff',
                            color: '#000',
                            cursor: 'pointer',
                            fontWeight: 400
                          }}
                        >
                          {formData.pplName ? `Změnit: ${formData.pplName}` : 'Vybrat výdejní místo'}
                        </button>
                      </div>
                    )}
                  </label>
                  )}
                </div>

                <h2 style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '.04em',
                  margin: '36px 0 12px'
                }}>
                  Kontaktní údaje
                </h2>

                <div style={{ marginBottom: '22px' }}>
                  <label style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '11px',
                    color: '#8a8a8a',
                    marginBottom: '4px'
                  }}>
                    <span style={{ fontWeight: 600 }}>Jméno a příjmení *</span>
                    <span style={{ fontWeight: 600 }}>*povinné</span>
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    style={{
                      width: '100%',
                      height: '36px',
                      border: '1px solid #000',
                      borderRadius: '4px',
                      padding: '0 12px',
                      font: 'inherit',
                      fontSize: '13px',
                      background: '#fff',
                      color: '#000',
                      outline: 'none'
                    }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: '12px', marginBottom: '22px' }}>
                  <div>
                    <label style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      color: '#8a8a8a',
                      marginBottom: '4px'
                    }}>
                      <span style={{ fontWeight: 600 }}>Předvolba *</span>
                    </label>
                    <select
                      value={formData.prefix}
                      onChange={(e) => setFormData({ ...formData, prefix: e.target.value })}
                      style={{
                        width: '100%',
                        height: '36px',
                        border: '1px solid #000',
                        borderRadius: '4px',
                        padding: '0 12px',
                        font: 'inherit',
                        fontSize: '13px',
                        background: '#fff url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%278%27 fill=%27none%27 stroke=%27%23000%27 stroke-width=%271.4%27%3E%3Cpath d=%27M1 1.5l5 5 5-5%27/%3E%3C/svg%3E") right 12px center no-repeat',
                        backgroundSize: '12px 8px',
                        color: '#000',
                        outline: 'none',
                        appearance: 'none',
                        paddingRight: '32px'
                      }}
                    >
                      <option value="+420">+420</option>
                      <option value="+421">+421</option>
                      <option value="+48">+48</option>
                      <option value="+49">+49</option>
                      <option value="+43">+43</option>
                    </select>
                  </div>
                  <div>
                    <label style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      color: '#8a8a8a',
                      marginBottom: '4px'
                    }}>
                      <span style={{ fontWeight: 600 }}>Telefon *</span>
                    </label>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      style={{
                        width: '100%',
                        height: '36px',
                        border: '1px solid #000',
                        borderRadius: '4px',
                        padding: '0 12px',
                        font: 'inherit',
                        fontSize: '13px',
                        background: '#fff',
                        color: '#000',
                        outline: 'none'
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => nextStep(3)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '100%',
                    height: '40px',
                    borderRadius: '4px',
                    border: '1px solid #000',
                    fontSize: '13px',
                    textTransform: 'uppercase',
                    letterSpacing: '.06em',
                    textDecoration: 'none',
                    background: '#000',
                    color: '#fff',
                    cursor: 'pointer',
                    fontWeight: 400
                  }}
                >
                  Uložit a pokračovat
                </button>
              </section>
            )}

            {/* Step 3: Payment */}
            {step === 3 && (
              <section>
                <h2 style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '.04em',
                  marginTop: 0,
                  marginBottom: '12px'
                }}>
                  Shrnutí
                </h2>

                <div style={{
                  border: '1px solid #000',
                  borderRadius: '4px',
                  marginBottom: '24px',
                  overflow: 'hidden'
                }}>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '16px',
                    padding: '12px',
                    fontSize: '12px'
                  }}>
                    <span>E-mail</span>
                    <span style={{ textAlign: 'right' }}>
                      {formData.email}
                      <button
                        type="button"
                        onClick={() => goToStep(1)}
                        style={{
                          background: 'none',
                          border: 'none',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          marginLeft: '8px',
                          color: '#000',
                          fontSize: '12px'
                        }}
                      >
                        Upravit
                      </button>
                    </span>
                  </div>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '16px',
                    padding: '12px',
                    borderTop: '1px solid #d9d9d9',
                    fontSize: '12px'
                  }}>
                    <span>Kontakt</span>
                    <span style={{ textAlign: 'right' }}>
                      {formData.name}<br />{formData.prefix} {formData.phone}
                      <button
                        type="button"
                        onClick={() => goToStep(2)}
                        style={{
                          background: 'none',
                          border: 'none',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          marginLeft: '8px',
                          color: '#000',
                          fontSize: '12px'
                        }}
                      >
                        Upravit
                      </button>
                    </span>
                  </div>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '16px',
                    padding: '12px',
                    borderTop: '1px solid #d9d9d9',
                    fontSize: '12px'
                  }}>
                    <span>Doprava</span>
                    <span style={{ textAlign: 'right' }}>
                      {formData.shippingMethod === 'zasilkovna'
                        ? formData.shippingCountry === 'SK'
                          ? 'Zásilkovna / Z-Box (Slovensko)'
                          : 'Zásilkovna (Česká republika)'
                        : formData.shippingMethod === 'ppl_parcelshop'
                          ? 'PPL ParcelShop (Česká republika)'
                          : 'Doprava'}{' '}
                      – {shippingCost === 0 ? 'Zdarma' : shippingCost + ' Kč'}
                      <button
                        type="button"
                        onClick={() => goToStep(2)}
                        style={{
                          background: 'none',
                          border: 'none',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          marginLeft: '8px',
                          color: '#000',
                          fontSize: '12px'
                        }}
                      >
                        Upravit
                      </button>
                    </span>
                  </div>
                </div>

                {/* Terms & GDPR Consent Checkbox */}
                <div style={{ margin: '20px 0 24px' }}>
                  <label style={{
                    display: 'flex',
                    gap: '12px',
                    alignItems: 'flex-start',
                    cursor: 'pointer'
                  }}>
                    <div style={{ position: 'relative', flexShrink: 0, marginTop: '2px' }}>
                      <input
                        type="checkbox"
                        checked={formData.termsAccepted}
                        onChange={(e) => {
                          setFormData({ ...formData, termsAccepted: e.target.checked });
                          if (e.target.checked) setTermsError('');
                        }}
                        style={{ position: 'absolute', opacity: 0, width: '100%', height: '100%', margin: 0, cursor: 'pointer', zIndex: 1 }}
                      />
                      <div style={{
                        width: '16px',
                        height: '16px',
                        border: termsError ? '1px solid #dc2626' : '1px solid #000',
                        borderRadius: '2px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: formData.termsAccepted ? '#000' : '#fff',
                        transition: 'all 0.15s ease'
                      }}>
                        {formData.termsAccepted && (
                          <svg width="10" height="8" viewBox="0 0 9 7" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M1 3.5L3.5 6L8 1" />
                          </svg>
                        )}
                      </div>
                    </div>
                    <span style={{
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '12px',
                      fontWeight: 400,
                      color: '#000',
                      lineHeight: '1.5'
                    }}>
                      Souhlasím s{' '}
                      <Link href="/obchodni-podminky" target="_blank" style={{ textDecoration: 'underline', fontWeight: 600, color: '#000' }}>
                        Obchodními podmínkami
                      </Link>
                      {' '}a beru na vědomí{' '}
                      <Link href="/ochrana-osobnich-udaju" target="_blank" style={{ textDecoration: 'underline', fontWeight: 600, color: '#000' }}>
                        Zásady ochrany osobních údajů
                      </Link>
                      . *
                    </span>
                  </label>
                  {termsError && (
                    <p style={{
                      margin: '6px 0 0 28px',
                      color: '#dc2626',
                      fontSize: '11px',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif'
                    }}>
                      {termsError}
                    </p>
                  )}
                </div>

                <AnimatedButton
                  type="submit"
                  disabled={loading}
                  loading={loading}
                  text="PŘEJÍT K PLATBĚ"
                  style={{
                    width: '100%',
                    height: '40px',
                    borderRadius: '4px',
                    fontSize: '13px',
                    letterSpacing: '.06em',
                    backgroundColor: loading ? '#808080' : '#000'
                  }}
                />
              </section>
            )}
          </form>
        </main>

        {/* Right Column - Order Summary */}
        <aside className="checkout-aside" style={{
          width: '100%',
          borderLeft: 'none',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 'auto',
          borderTop: '1px solid #000',
          marginTop: '32px'
        }}>
          <div style={{
            height: '41px',
            display: 'flex',
            alignItems: 'center',
            padding: '0 12px',
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '.04em',
            borderBottom: '1px solid #000',
            background: '#f5f5f5'
          }}>
            Souhrn objednávky
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {/* Cart Items */}
            {items.map((item) => (
              <div key={`${item.productId}-${item.size}`} style={{
                display: 'grid',
                gridTemplateColumns: '107px 1fr',
                borderBottom: '1px solid #000'
              }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden'
                }}>
                  <img
                    src={item.image}
                    alt={item.name}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'block',
                      objectFit: 'cover'
                    }}
                  />
                </div>
                <div style={{
                  padding: '14px 12px',
                  fontSize: '12px',
                  lineHeight: '1.7'
                }}>
                  <div style={{
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '.03em',
                    fontSize: '12px',
                    marginBottom: '4px'
                  }}>
                    {item.name}
                  </div>
                  <div>{item.size} × {item.quantity}</div>
                  {isMadeToOrderProduct(item) && (
                    <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      Výroba na objednávku
                    </div>
                  )}
                  <div style={{ marginTop: '8px', fontWeight: 600 }}>
                    {(item.price * item.quantity).toLocaleString('cs-CZ')} Kč
                  </div>
                </div>
              </div>
            ))}

            {/* Made-to-Order Delivery Estimate & Mixed Cart Notice */}
            {(() => {
              const comp = analyzeCartComposition(items);
              if (!comp.hasMadeToOrder) return null;
              const est = getMadeToOrderDeliveryEstimate();
              return (
                <div style={{ padding: '14px 12px', borderBottom: '1px solid #000', background: '#fff', fontSize: '12px', lineHeight: '1.5' }}>
                  <div style={{ fontWeight: 700, textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '0.03em' }}>
                    Výroba na objednávku · Doručení {est.formatted}
                  </div>
                  <p style={{ margin: 0, color: '#333' }}>
                    {comp.isMixed
                      ? `Váš košík obsahuje položky vyráběné na objednávku i skladem. Celou objednávku odešleme společně v jednom balíku po dokončení výroby (do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů).`
                      : `Objednané zboží tiskneme až po přijetí objednávky. Odeslání do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů.`}
                    {est.isAfterChristmas ? ' Doručení po Vánocích.' : ''}
                  </p>
                </div>
              );
            })()}

            {/* Promo Code */}
            <div style={{
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-end',
              padding: '20px 12px',
              borderBottom: '1px solid #000'
            }}>
              <div style={{ flex: 1, marginBottom: 0 }}>
                <label style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '11px',
                  color: '#8a8a8a',
                  marginBottom: '4px'
                }}>
                  Promo kód
                </label>
                <input
                  type="text"
                  value={formData.promoCode}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setFormData({ ...formData, promoCode: nextVal });
                    setPromoError('');
                    setPromoSuccess('');
                    if (appliedPromoCode && nextVal.trim().toUpperCase() !== appliedPromoCode) {
                      setAppliedPromoCode('');
                      setDiscount(0);
                    }
                  }}
                  placeholder="KÓD"
                  style={{
                    width: '100%',
                    height: '36px',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    padding: '0 12px',
                    font: 'inherit',
                    fontSize: '13px',
                    background: '#fff',
                    color: '#000',
                    outline: 'none'
                  }}
                />
              </div>
              <button
                type="button"
                onClick={handleApplyPromo}
                disabled={loading}
                style={{
                  background: 'none',
                  border: '0',
                  height: '36px',
                  padding: '0 8px',
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                  textDecoration: 'underline',
                  cursor: loading ? 'not-allowed' : 'pointer'
                }}
              >
                Použít
              </button>
            </div>
            {promoError && (
              <div style={{
                color: '#d00',
                fontSize: '11px',
                padding: '8px 12px',
                borderBottom: '1px solid #000'
              }}>
                {promoError}
              </div>
            )}
            {promoSuccess && !promoError && (
              <div style={{
                color: '#16a34a',
                fontSize: '11px',
                padding: '8px 12px',
                borderBottom: '1px solid #000'
              }}>
                {promoSuccess}
              </div>
            )}

            {/* Summary Lines */}
            <div style={{
              padding: '16px 12px',
              borderBottom: '1px solid #000'
            }}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '.03em',
                padding: '5px 0'
              }}>
                <span>Mezisoučet</span>
                <span>{subtotal.toLocaleString('cs-CZ')} Kč</span>
              </div>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '.03em',
                padding: '5px 0'
              }}>
                <span>Doprava</span>
                <span style={{ color: shippingCost === 0 ? '#2ecc40' : '#000' }}>
                  {shippingCost === 0 ? 'Zdarma' : shippingCost.toLocaleString('cs-CZ') + ' Kč'}
                </span>
              </div>
              {amountToFreeShipping > 0 && (
                <div style={{
                  padding: '14px 0 16px',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center'
                }}>
                  <button
                    type="button"
                    onClick={() => router.push('/')}
                    className="pill"
                  >
                    Přidejte zboží za {amountToFreeShipping.toLocaleString('cs-CZ')} Kč pro dopravu zdarma!
                  </button>
                </div>
              )}
              {discount > 0 && (
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '.03em',
                  padding: '5px 0'
                }}>
                  <span>Sleva</span>
                  <span>-{discount.toLocaleString('cs-CZ')} Kč</span>
                </div>
              )}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '12px',
                fontWeight: 700,
                padding: '5px 0'
              }}>
                <span>Celkem</span>
                <span>{total.toLocaleString('cs-CZ')} Kč</span>
              </div>
            </div>

            <div style={{
              padding: '16px 12px',
              borderBottom: '1px solid #000',
              textAlign: 'center'
            }}>
              <p style={{
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '.03em',
                margin: '0 0 12px 0',
                color: '#000'
              }}>
                BEZPEČNĚ PŘIJÍMÁME
              </p>
              <img
                src="/payment-methods.jpg"
                alt="Payment Methods: Visa, Mastercard, GoPay, PayPal, Apple Pay"
                style={{
                  height: '80px',
                  width: 'auto',
                  display: 'inline-block'
                }}
              />
            </div>

            {/* Customer Support */}
            <div style={{
              padding: '16px 12px',
              textAlign: 'center',
              borderBottom: '1px solid #000'
            }}>
              <p style={{
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '.03em',
                margin: '0 0 12px 0',
                color: '#000'
              }}>
                ZÁKAZNICKÁ PODPORA
              </p>
              <p style={{
                fontSize: '11px',
                margin: '0 0 12px 0',
                color: '#666',
                lineHeight: '1.4'
              }}>
                Naše klientská podpora je k dispozici od pondělí do soboty 9:30 - 19:00
              </p>

              {/* WhatsApp Button */}
              <a
                href="https://wa.me/420775181107"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-block',
                  border: '1px solid #000',
                  borderRadius: '2px',
                  padding: '8px 12px',
                  fontSize: '11px',
                  textDecoration: 'underline',
                  color: '#000',
                  marginBottom: '8px',
                  marginRight: '8px',
                  textTransform: 'uppercase',
                  fontWeight: 500
                }}
              >
                WHATSAPP +420775181107
              </a>

              {/* Phone Button */}
              <a
                href="tel:+420775181107"
                style={{
                  display: 'inline-block',
                  border: '1px solid #000',
                  borderRadius: '2px',
                  padding: '8px 12px',
                  fontSize: '11px',
                  textDecoration: 'underline',
                  color: '#000',
                  textTransform: 'uppercase',
                  fontWeight: 500
                }}
              >
                ZAVOLEJTE NÁM NA +420775181107
              </a>
            </div>

            {/* Bullets */}
            <ul style={{
              padding: '16px 12px 24px',
              listStyle: 'disc inside',
              fontSize: '12px',
              lineHeight: '1.9',
              margin: 0
            }}>
              <li>Bezpečná platba</li>
              <li>
                {analyzeCartComposition(items).hasMadeToOrder
                  ? `Výroba na objednávku · odeslání do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů`
                  : 'Rychlé doručení'}
              </li>
            </ul>
          </div>
        </aside>
      </div>

      {/* Thin Footer */}
      <footer style={{
        height: '46px',
        backgroundColor: '#fff',
        borderTop: '1px solid #000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0
      }}>
        <p style={{
          margin: 0,
          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
          fontSize: '11px',
          fontWeight: 400,
          color: '#666',
          letterSpacing: '0.03em',
          textAlign: 'center'
        }}>
          ufosport.cz {new Date().getFullYear()}
        </p>
      </footer>

      {/* PPL Modal */}
      {isPplModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            height: '100%',
            maxHeight: '100vh',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '16px',
              borderBottom: '1px solid #000',
              backgroundColor: '#000',
              flexShrink: 0,
              minHeight: '56px',
              zIndex: 102,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '14px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: '#fff',
                flex: 1,
              }}
            >
              Vyberte výdejní místo PPL
            </h2>
            <button
              type="button"
              onClick={() => setIsPplModalOpen(false)}
              style={{
                background: 'none',
                border: '1px solid #fff',
                color: '#fff',
                padding: '8px 16px',
                fontSize: '12px',
                fontWeight: 600,
                textTransform: 'uppercase',
                cursor: 'pointer',
                borderRadius: '4px',
                flexShrink: 0,
                marginLeft: '12px',
                minHeight: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              Zavřít
            </button>
          </div>
          <div
            style={{
              position: 'relative',
              flex: 1,
              width: '100%',
              minHeight: '500px',
              backgroundColor: '#f5f5f5',
              overflow: 'auto',
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {pplMapStatus === 'loading' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                  fontSize: '13px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#000',
                  backgroundColor: '#f5f5f5',
                  zIndex: 1,
                }}
              >
                Načítám mapu PPL výdejních míst…
              </div>
            )}
            {pplMapStatus === 'error' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  padding: '24px',
                  textAlign: 'center',
                  backgroundColor: '#fff',
                  color: '#000',
                  zIndex: 2,
                }}
              >
                <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, textTransform: 'uppercase' }}>
                  Mapu PPL se nepodařilo načíst.
                </p>
                <button
                  type="button"
                  onClick={() => setPplReloadKey((k) => k + 1)}
                  style={{
                    border: '1px solid #000',
                    backgroundColor: '#000',
                    color: '#fff',
                    padding: '10px 20px',
                    fontSize: '12px',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                  }}
                >
                  Zkusit znovu
                </button>
              </div>
            )}
            <div
              ref={pplMapRef}
              id="ppl-parcelshop-map"
              data-language="cs"
              data-mode="default"
              style={{
                width: '100%',
                height: '100%',
                minHeight: '500px',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
