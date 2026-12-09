'use client';

import { useCartStore, useCartHydration } from '@/lib/cart-store';
import { calculateShippingCost } from '@/lib/shipping';
import { useSavedProductsStore } from '@/lib/saved-products-store';
import { useRecentlyViewedStore } from '@/lib/recently-viewed-store';
import { useSession } from 'next-auth/react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState, useRef } from 'react';
import CartLineItem from '@/components/CartLineItem';
import DeleteConfirmModal from '@/components/DeleteConfirmModal';
import AnimatedButton from '@/components/AnimatedButton';
import { analyzeCartComposition, MADE_TO_ORDER_DEFAULTS } from '@/lib/made-to-order';

interface Product {
  id: string;
  name: string;
  price: number;
  image?: string;
  slug: string;
}

function EmptyCartLink({ href, text }: { href: string; text: string }) {
  return (
    <a
      href={href}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#fff',
        color: '#000',
        fontWeight: 'normal',
        textTransform: 'uppercase',
        letterSpacing: 'tight',
        transition: 'all 0.3s',
        border: '1px solid #000',
        fontSize: '13px',
        borderRadius: '4px',
        padding: '11.8px 25.6px',
        textDecoration: 'none'
      }}
    >
      {text}
    </a>
  );
}

export default function CartPage() {
  const hasHydrated = useCartHydration();
  const [savingItem, setSavingItem] = useState<string | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteItemData, setDeleteItemData] = useState<{ productId: string; productName: string; size: string } | null>(null);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<Product[]>([]);
  const router = useRouter();
  const pathname = usePathname();
  const { data: session } = useSession();
  const { items, updateQuantity, removeItem, getTotal, getItemCount } = useCartStore();
  const { addProduct } = useSavedProductsStore();
  const savedIds = useSavedProductsStore((state) => state.savedIds);
  const cartItemCount = getItemCount();
  const isKosik = pathname === '/kosik';
  const desktopEmptyVybranoRef = useRef<HTMLDivElement>(null);
  const mobileEmptyVybranoRef = useRef<HTMLDivElement>(null);
  const [emptyVybranoCanScrollLeft, setEmptyVybranoCanScrollLeft] = useState(false);
  const [emptyVybranoCanScrollRight, setEmptyVybranoCanScrollRight] = useState(false);

  const updateEmptyVybranoArrows = () => {
    const el = desktopEmptyVybranoRef.current;
    if (!el) return;
    setEmptyVybranoCanScrollLeft(el.scrollLeft > 0);
    setEmptyVybranoCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
  };

  const recentlyViewedRef = useRef<HTMLDivElement>(null);
  const desktopRecentlyViewedRef = useRef<HTMLDivElement>(null);
  const [recentlyViewedCanScrollLeft, setRecentlyViewedCanScrollLeft] = useState(false);
  const [recentlyViewedCanScrollRight, setRecentlyViewedCanScrollRight] = useState(false);

  const updateRecentlyViewedArrows = () => {
    const el = desktopRecentlyViewedRef.current;
    if (!el) return;
    setRecentlyViewedCanScrollLeft(el.scrollLeft > 0);
    setRecentlyViewedCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
  };

  const [recentlyViewed, setRecentlyViewed] = useState<any[]>([]);
  const [showPromoCode, setShowPromoCode] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [promoError, setPromoError] = useState('');
  const [promoSuccess, setPromoSuccess] = useState('');

  useEffect(() => {
    const fetchAllProducts = async () => {
      try {
        const res = await fetch('/api/products?limit=1000');
        const data = await res.json();
        let products = [];
        if (Array.isArray(data)) {
          products = data;
        } else if (data.products && Array.isArray(data.products)) {
          products = data.products;
        }

        const productsWithImage = products.map((p: any) => ({
          ...p,
          image: p.productImage || (p.images && p.images.length > 0 ? p.images[0] : ''),
        }));
        setAllProducts(productsWithImage);
      } catch (error) {
        console.error('Failed to fetch products:', error);
      }
    };

    fetchAllProducts();
  }, []);

  useEffect(() => {
    if (allProducts.length > 0 && selectedProducts.length === 0) {
      const shuffled = [...allProducts].sort(() => Math.random() - 0.5);
      setSelectedProducts(shuffled.slice(0, 9));
    }
  }, [allProducts, selectedProducts.length]);

  useEffect(() => {
    if (selectedProducts.length > 0) {
      setTimeout(updateEmptyVybranoArrows, 200);
    }
  }, [selectedProducts]);

  useEffect(() => {
    const recent = useRecentlyViewedStore.getState().getRecentProducts(9);
    setRecentlyViewed(recent);
  }, []);

  useEffect(() => {
    const unsubscribe = useRecentlyViewedStore.subscribe(
      () => {
        const recent = useRecentlyViewedStore.getState().getRecentProducts(9);
        setRecentlyViewed(recent);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (recentlyViewed.length > 0) {
      setTimeout(updateRecentlyViewedArrows, 200);
    }
  }, [recentlyViewed]);

  useEffect(() => {
    const handleResize = () => {
      updateEmptyVybranoArrows();
      updateRecentlyViewedArrows();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleOpenDeleteModal = (productId: string, productName: string, size: string) => {
    setDeleteItemData({ productId, productName, size });
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDelete = () => {
    if (deleteItemData) {
      removeItem(deleteItemData.productId, deleteItemData.size);
      setIsDeleteModalOpen(false);
      setDeleteItemData(null);
    }
  };

  const handleCloseDeleteModal = () => {
    setIsDeleteModalOpen(false);
    setDeleteItemData(null);
  };

  const handleSaveForLater = async (item: typeof items[0]) => {
    setSavingItem(item.productId);
    try {
      addProduct(item.productId);

      if (session?.user) {
        await fetch('/api/saved-products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: item.productId }),
        });
      }

      removeItem(item.productId, item.size);
    } catch (error) {
      console.error('Error saving product:', error);
    } finally {
      setSavingItem(null);
    }
  };

  const total = getTotal();
  const shippingCost = calculateShippingCost(total, 'zasilkovna');
  const finalPrice = Math.max(0, total + shippingCost - discountAmount);

  const validateAndApplyPromo = async (rawCode: string, orderTotal: number) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean || orderTotal <= 0) return;

    setPromoError('');
    setPromoSuccess('');
    try {
      const userEmail = session?.user?.email || undefined;
      const response = await fetch('/api/promo-codes/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: clean,
          orderAmount: orderTotal,
          email: userEmail,
          preview: !userEmail,
        }),
      });
      const data = await response.json();
      if (response.ok && data.valid) {
        const confirmedCode = data.code || clean;
        setPromoCode(confirmedCode);
        setAppliedPromoCode(confirmedCode);
        setDiscountAmount(data.discountAmount);
        setPromoSuccess(data.message || `Sleva ${data.discountAmount} Kč byla použita`);
        try {
          sessionStorage.setItem('ufo_promo_code', confirmedCode);
        } catch {
          // ignore storage errors
        }
      } else {
        setDiscountAmount(0);
        setAppliedPromoCode('');
        setPromoError(data.error || 'Neplatný promo kód');
      }
    } catch {
      setDiscountAmount(0);
      setAppliedPromoCode('');
      setPromoError('Chyba při ověřování promo kódu');
    }
  };

  const handleApplyPromoCode = () => {
    validateAndApplyPromo(promoCode, total);
  };

  const handlePromoInputChange = (val: string) => {
    setPromoCode(val);
    setPromoError('');
    setPromoSuccess('');
    if (appliedPromoCode && val.trim().toUpperCase() !== appliedPromoCode) {
      setAppliedPromoCode('');
      setDiscountAmount(0);
      try {
        sessionStorage.removeItem('ufo_promo_code');
      } catch {
        // ignore storage errors
      }
    }
  };

  // Auto-apply ?kod= / ?promo= or stored promo code once cart hydrates
  useEffect(() => {
    if (!hasHydrated || items.length === 0 || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get('kod') || params.get('promo');
    const savedCode = sessionStorage.getItem('ufo_promo_code');
    const initialCode = (urlCode || savedCode || '').trim().toUpperCase();
    if (initialCode && !appliedPromoCode) {
      setShowPromoCode(true);
      setPromoCode(initialCode);
      validateAndApplyPromo(initialCode, total);
    }
  }, [hasHydrated, items.length]);

  // Keep discount synced when item quantities or items change in cart
  useEffect(() => {
    if (!hasHydrated || !appliedPromoCode || total <= 0) return;
    validateAndApplyPromo(appliedPromoCode, total);
  }, [total]);

  const goToCheckout = (url: string = '/pokladna') => {
    const codeToForward = appliedPromoCode || (discountAmount > 0 ? promoCode.trim().toUpperCase() : '');
    if (codeToForward) {
      const sep = url.includes('?') ? '&' : '?';
      router.push(`${url}${sep}promo=${encodeURIComponent(codeToForward)}`);
    } else {
      router.push(url);
    }
  };

  if (!hasHydrated) {
    return <div className="min-h-screen bg-white" />;
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-white flex flex-col relative">
        <style>{`
          .carousel-container:hover .carousel-arrow {
            opacity: 1 !important;
          }
        `}</style>
        {/* Header */}
        <div className="w-full md:w-[1426px]" style={{ position: 'relative', margin: '0 auto', height: '226px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px' }}>
          <h1 className="text-center uppercase" style={{
            fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
            fontSize: '22px',
            fontWeight: 700,
            lineHeight: '22px',
            letterSpacing: '0.03em',
            fontStretch: 'condensed',
            margin: 0
          }}>
            NÁKUPNÍ KOŠÍK
          </h1>
        </div>

        {/* Navigation Panel */}
        <div className="w-full md:w-[995px]" style={{
          position: 'relative',
          margin: '0 auto',
          height: '44px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '24px',
          padding: '0 16px',
          overflow: 'visible',
          zIndex: 10
        }}>
          <div className="group" style={{ position: 'relative', zIndex: 2 }}>
            <Link
              href="/ulozeno"
              className="whitespace-nowrap uppercase tracking-tight font-normal text-sm"
              style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 400,
                lineHeight: '19.6px',
                color: '#000',
                textDecoration: 'none',
                padding: '0 8px',
                display: 'block'
              }}
            >
              ULOŽENÉ POLOŽKY ({savedIds.length})
            </Link>
            <div
              className="absolute pointer-events-none"
              style={{
                inset: '-4px',
                border: '1px solid #000000',
                borderRadius: '4px',
                opacity: 0
              }}
            />
          </div>
          <div className="group" style={{ position: 'relative', zIndex: 2 }}>
            <div
              className="whitespace-nowrap uppercase tracking-tight font-normal text-sm"
              style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 400,
                lineHeight: '19.6px',
                color: '#000',
                padding: '0 8px',
                display: 'block'
              }}
            >
              KOŠÍK (0)
            </div>
            <div
              className="absolute pointer-events-none"
              style={{
                inset: '-4px',
                border: '1px solid #000000',
                borderRadius: '4px',
                opacity: 1
              }}
            />
          </div>
        </div>

        {/* Empty Cart Message */}
        <div style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <div style={{ width: '100%', position: 'relative', padding: '0 16px', boxSizing: 'border-box', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
            <div className="flex flex-col items-center justify-center px-8 text-center" style={{ minHeight: '300px' }}>
              <p style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '14px',
                fontWeight: 400,
                marginBottom: '24px'
              }}>
                Váš košík je prázdný
              </p>
              <EmptyCartLink href="/" text="POKRAČOVAT V NÁKUPU" />
            </div>
          </div>
        </div>

        {/* VYBRÁNO PRO VÁS Section */}
        {selectedProducts.length > 0 && (
          <>
            {/* Desktop */}
            <div className="hidden md:flex" style={{ flexDirection: 'column', borderTop: '1px solid #000', borderBottom: '1px solid #000', position: 'relative', width: '100%', minHeight: '0' }}>
              <div style={{ height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: '1px solid #000', flexShrink: 0 }}>
                <h3 style={{
                  fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  fontStretch: 'condensed',
                  margin: '0',
                  textAlign: 'center'
                }}>
                  VYBRÁNO PRO VÁS
                </h3>
              </div>

              <div style={{ position: 'relative', width: '100%', height: '1000px' }} className="carousel-container">
                {emptyVybranoCanScrollLeft && (
                  <button
                    onClick={() => {
                      if (desktopEmptyVybranoRef.current) {
                        const itemWidth = desktopEmptyVybranoRef.current.clientWidth / 4.5;
                        desktopEmptyVybranoRef.current.scrollBy({ left: -itemWidth * 2, behavior: 'smooth' });
                      }
                    }}
                    style={{
                      position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)',
                      zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', border: '1px solid #000', borderRadius: '4px',
                      backgroundColor: '#fff', cursor: 'pointer', padding: '0',
                      opacity: 0,
                      transition: 'opacity 0.2s ease'
                    }}
                    className="carousel-arrow"
                  >
                    <svg style={{ width: '14px', height: '14px', stroke: '#000', fill: 'none' }} viewBox="0 0 24 24" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                )}
                {emptyVybranoCanScrollRight && (
                  <button
                    onClick={() => {
                      if (desktopEmptyVybranoRef.current) {
                        const itemWidth = desktopEmptyVybranoRef.current.clientWidth / 4.5;
                        desktopEmptyVybranoRef.current.scrollBy({ left: itemWidth * 2, behavior: 'smooth' });
                      }
                    }}
                    style={{
                      position: 'absolute', right: '16px', top: '50%', transform: 'translateY(-50%)',
                      zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', border: '1px solid #000', borderRadius: '4px',
                      backgroundColor: '#fff', cursor: 'pointer', padding: '0',
                      opacity: 0,
                      transition: 'opacity 0.2s ease'
                    }}
                    className="carousel-arrow"
                  >
                    <svg style={{ width: '14px', height: '14px', stroke: '#000', fill: 'none' }} viewBox="0 0 24 24" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                )}

                <div
                  ref={desktopEmptyVybranoRef}
                  onScroll={updateEmptyVybranoArrows}
                  style={{
                    display: 'flex',
                    overflowX: 'auto',
                    overflowY: 'hidden',
                    gap: '0',
                    padding: '0',
                    scrollBehavior: 'smooth',
                    WebkitOverflowScrolling: 'touch',
                    scrollbarWidth: 'none',
                    scrollSnapType: 'x mandatory',
                    cursor: 'grab',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    width: '100%',
                    height: '100%'
                  }}
                  className="select-none"
                >
                  {selectedProducts.map((product, index) => (
                    <div key={product.id} style={{ display: 'flex', flex: '0 0 calc(100% / 4.5)', scrollSnapAlign: 'start', scrollSnapStop: 'always', minHeight: 0 }}>
                      {index > 0 && <div style={{ width: '1px', backgroundColor: '#000', flex: '0 0 1px' }} />}
                      <Link
                        href={`/produkty/${product.slug}`}
                        style={{ display: 'flex', flexDirection: 'column', width: '100%', padding: '16px 12px', textDecoration: 'none' }}
                        className="hover:opacity-80 transition-opacity"
                      >
                        <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', backgroundColor: '#ffffff', overflow: 'hidden', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
                          {product.image && (
                            <img
                              src={product.image}
                              alt={product.name}
                              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                              loading="lazy"
                              onError={(e) => {
                                const img = e.target as HTMLImageElement;
                                img.style.display = 'none';
                              }}
                            />
                          )}
                        </div>
                        <h4 style={{
                          fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '11px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          marginTop: 0,
                          marginBottom: '2px',
                          letterSpacing: '0.03em',
                          fontStretch: 'condensed',
                          color: '#000000',
                          lineHeight: '1.2',
                          textAlign: 'center'
                        }}>
                          {product.name}
                        </h4>
                        <p style={{
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '10px',
                          fontWeight: 400,
                          lineHeight: '1.2',
                          color: '#000000',
                          margin: '0 0 4px 0',
                          textAlign: 'center'
                        }}>{product.price} Kč</p>
                        <div style={{
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '10px',
                          fontWeight: 400,
                          lineHeight: '1.2',
                          color: '#000000',
                          textDecoration: 'underline',
                          textAlign: 'center'
                        }}>
                          Přidat do košíku
                        </div>
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile */}
            <div className="md:hidden flex flex-col" style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000', position: 'relative', width: '100%' }}>
              <div style={{ height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: '1px solid #000' }}>
                <h3 style={{
                  fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  fontStretch: 'condensed',
                  margin: '0',
                  textAlign: 'center'
                }}>
                  VYBRÁNO PRO VÁS
                </h3>
              </div>

              <div ref={mobileEmptyVybranoRef} style={{ display: 'flex', overflowX: 'auto', overflowY: 'hidden', gap: '0', padding: '0', scrollBehavior: 'smooth', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', scrollSnapType: 'x mandatory', cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none', width: '100%' }} className="select-none">
                {selectedProducts.map((product, index) => (
                  <div key={product.id} style={{ display: 'flex', flex: '0 0 calc(50% - 0.5px)', scrollSnapAlign: 'start', scrollSnapStop: 'always' }}>
                    {index > 0 && <div style={{ width: '1px', backgroundColor: '#000', flex: '0 0 1px' }} />}
                    <a href={`/produkty/${product.slug}`} style={{ textDecoration: 'none', display: 'flex', flexDirection: 'column', width: '100%', padding: '16px 12px', flex: 1 }}>
                      <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', backgroundColor: '#ffffff', overflow: 'hidden', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {product.image && (
                          <img
                            src={product.image}
                            alt={product.name}
                            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                            loading="lazy"
                            onError={(e) => {
                              const img = e.target as HTMLImageElement;
                              img.style.display = 'none';
                            }}
                          />
                        )}
                      </div>
                      <h4 style={{ fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', fontStretch: 'condensed', margin: '0 0 4px 0', textAlign: 'center', color: '#000', lineHeight: '1.2' }}>{product.name}</h4>
                      <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', textAlign: 'center', color: '#000', lineHeight: '1.2' }}>{product.price} Kč</p>
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* PROHLÍŽELI JSTE Section */}
        {recentlyViewed.length > 0 && (
          <>
            {/* Desktop */}
            <div className="hidden md:flex" style={{ flexDirection: 'column', borderTop: '1px solid #000', borderBottom: '1px solid #000', position: 'relative', width: '100%', minHeight: '0' }}>
              <div style={{ height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: '1px solid #000', flexShrink: 0 }}>
                <h3 style={{
                  fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  fontStretch: 'condensed',
                  margin: '0',
                  textAlign: 'center'
                }}>
                  PROHLÍŽELI JSTE
                </h3>
              </div>

              <div style={{ position: 'relative', width: '100%', height: '1000px' }} className="carousel-container">
                {recentlyViewedCanScrollLeft && (
                  <button
                    onClick={() => {
                      if (desktopRecentlyViewedRef.current) {
                        const itemWidth = desktopRecentlyViewedRef.current.clientWidth / 4.5;
                        desktopRecentlyViewedRef.current.scrollBy({ left: -itemWidth * 2, behavior: 'smooth' });
                      }
                    }}
                    style={{
                      position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)',
                      zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', border: '1px solid #000', borderRadius: '4px',
                      backgroundColor: '#fff', cursor: 'pointer', padding: '0',
                      opacity: 0,
                      transition: 'opacity 0.2s ease'
                    }}
                    className="carousel-arrow"
                  >
                    <svg style={{ width: '14px', height: '14px', stroke: '#000', fill: 'none' }} viewBox="0 0 24 24" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                )}
                {recentlyViewedCanScrollRight && (
                  <button
                    onClick={() => {
                      if (desktopRecentlyViewedRef.current) {
                        const itemWidth = desktopRecentlyViewedRef.current.clientWidth / 4.5;
                        desktopRecentlyViewedRef.current.scrollBy({ left: itemWidth * 2, behavior: 'smooth' });
                      }
                    }}
                    style={{
                      position: 'absolute', right: '16px', top: '50%', transform: 'translateY(-50%)',
                      zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', border: '1px solid #000', borderRadius: '4px',
                      backgroundColor: '#fff', cursor: 'pointer', padding: '0',
                      opacity: 0,
                      transition: 'opacity 0.2s ease'
                    }}
                    className="carousel-arrow"
                  >
                    <svg style={{ width: '14px', height: '14px', stroke: '#000', fill: 'none' }} viewBox="0 0 24 24" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                )}

                <div
                  ref={desktopRecentlyViewedRef}
                  onScroll={updateRecentlyViewedArrows}
                  style={{
                    display: 'flex',
                    overflowX: 'auto',
                    overflowY: 'hidden',
                    gap: '0',
                    padding: '0',
                    scrollBehavior: 'smooth',
                    WebkitOverflowScrolling: 'touch',
                    scrollbarWidth: 'none',
                    scrollSnapType: 'x mandatory',
                    cursor: 'grab',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    width: '100%',
                    height: '100%'
                  }}
                  className="select-none"
                >
                  {recentlyViewed.map((product, index) => (
                    <div key={product.id} style={{ display: 'flex', flex: '0 0 calc(100% / 4.5)', scrollSnapAlign: 'start', scrollSnapStop: 'always', minHeight: 0 }}>
                      {index > 0 && <div style={{ width: '1px', backgroundColor: '#000', flex: '0 0 1px' }} />}
                      <Link
                        href={`/produkty/${product.slug}`}
                        style={{ display: 'flex', flexDirection: 'column', width: '100%', padding: '16px 12px', textDecoration: 'none' }}
                        className="hover:opacity-80 transition-opacity"
                      >
                        <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', backgroundColor: '#ffffff', overflow: 'hidden', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
                          {product.image && (
                            <img
                              src={product.image}
                              alt={product.name}
                              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                              loading="lazy"
                              onError={(e) => {
                                const img = e.target as HTMLImageElement;
                                img.style.display = 'none';
                              }}
                            />
                          )}
                        </div>
                        <h4 style={{
                          fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '11px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          marginTop: 0,
                          marginBottom: '2px',
                          letterSpacing: '0.03em',
                          fontStretch: 'condensed',
                          color: '#000000',
                          lineHeight: '1.2',
                          textAlign: 'center'
                        }}>
                          {product.name}
                        </h4>
                        <p style={{
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '10px',
                          fontWeight: 400,
                          lineHeight: '1.2',
                          color: '#000000',
                          margin: '0 0 4px 0',
                          textAlign: 'center'
                        }}>{product.price} Kč</p>
                        <div style={{
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '10px',
                          fontWeight: 400,
                          lineHeight: '1.2',
                          color: '#000000',
                          textDecoration: 'underline',
                          textAlign: 'center'
                        }}>
                          Přidat do košíku
                        </div>
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile */}
            <div className="md:hidden flex flex-col" style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000', marginTop: selectedProducts.length > 0 ? '-1px' : '0', position: 'relative', width: '100%' }}>
              <div style={{ height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: '1px solid #000' }}>
                <h3 style={{
                  fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  fontStretch: 'condensed',
                  margin: '0',
                  textAlign: 'center'
                }}>
                  PROHLÍŽELI JSTE
                </h3>
              </div>

              <div ref={recentlyViewedRef} style={{ display: 'flex', overflowX: 'auto', overflowY: 'hidden', gap: '0', padding: '0', scrollBehavior: 'smooth', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', scrollSnapType: 'x mandatory', cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none', width: '100%' }} className="select-none">
                {recentlyViewed.map((product, index) => (
                  <div key={product.id} style={{ display: 'flex', flex: '0 0 calc(50% - 0.5px)', scrollSnapAlign: 'start', scrollSnapStop: 'always' }}>
                    {index > 0 && <div style={{ width: '1px', backgroundColor: '#000', flex: '0 0 1px' }} />}
                    <a href={`/produkty/${product.slug}`} style={{ textDecoration: 'none', display: 'flex', flexDirection: 'column', width: '100%', padding: '16px 12px', flex: 1 }}>
                      <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', backgroundColor: '#ffffff', overflow: 'hidden', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {product.image && (
                          <img
                            src={product.image}
                            alt={product.name}
                            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                            loading="lazy"
                            onError={(e) => {
                              const img = e.target as HTMLImageElement;
                              img.style.display = 'none';
                            }}
                          />
                        )}
                      </div>
                      <h4 style={{ fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', fontStretch: 'condensed', margin: '0 0 4px 0', textAlign: 'center', color: '#000', lineHeight: '1.2' }}>{product.name}</h4>
                      <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', textAlign: 'center', color: '#000', lineHeight: '1.2' }}>{product.price} Kč</p>
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Mobile Footer Sections */}
        <div className="md:hidden" style={{
          width: '100%',
          padding: '12px 16px',
          borderTop: '1px solid #000',
          borderBottom: '1px solid #000',
          boxSizing: 'border-box',
          flexDirection: 'column',
          gap: '12px',
          alignItems: 'center'
        }}>
          <h3 style={{
            fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
            fontSize: '11px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.03em',
            margin: '0',
            color: '#000',
            textAlign: 'center'
          }}>
            BEZPEČNĚ PŘIJÍMÁME
          </h3>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
            <img src="/payment-methods.jpg" alt="Payment Methods" style={{ height: '60px', width: 'auto', maxWidth: '100%' }} />
          </div>
        </div>

        <div className="md:hidden" style={{
          width: '100%',
          padding: '12px 16px',
          borderTop: '1px solid #000',
          borderBottom: '1px solid #000',
          boxSizing: 'border-box',
          flexDirection: 'column',
          gap: '8px'
        }}>
          <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', color: '#000', lineHeight: '1.4' }}>
            {analyzeCartComposition(items).hasMadeToOrder
              ? `• Vyrábíme na objednávku, odesíláme do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů`
              : '• Odesíláme ASAP'}
          </p>
          <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', color: '#000', lineHeight: '1.4' }}>• Možnost vrácení do 14ti dnů</p>
          <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', color: '#000', lineHeight: '1.4' }}>• VOODOO808 natiskne vaše tričko</p>
          <p style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: '11px', fontWeight: 400, margin: '0', color: '#000', lineHeight: '1.4' }}>• AKA47 odešle vaší objednávkou</p>
        </div>

        <div className="md:hidden" style={{ height: '92px' }} />

        {/* Desktop White Footer for Empty Cart */}
        <div className="footer-container hidden md:flex" style={{
          position: 'relative',
          left: 0,
          right: 0,
          width: '100%',
          backgroundColor: '#fff',
          borderTop: '1px solid #000',
          zIndex: 30,
          height: '328px',
          display: 'flex',
          flexDirection: 'row',
          padding: '24px 0',
          boxSizing: 'border-box'
        }}>
          <div className="footer-section" style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <h3 style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              margin: '0',
              color: '#000'
            }}>
              BEZPEČNĚ PŘIJÍMÁME
            </h3>
            <div style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              justifyContent: 'center',
              flexWrap: 'wrap'
            }}>
              <img src="/payment-methods.jpg" alt="Payment Methods" style={{ height: '96px', width: 'auto' }} />
            </div>
          </div>

          <div className="footer-section" style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <h3 style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              margin: '0',
              color: '#000'
            }}>
              ZÁKAZNICKÁ PODPORA
            </h3>
            <p style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '11px',
              fontWeight: 400,
              margin: '0 0 8px 0',
              color: '#000',
              lineHeight: '1.3'
            }}>
              Naše zákaznická podpora je vám k dispozici od Pondělí do Soboty 9:30 - 19:00
            </p>
            <div style={{
              display: 'flex',
              gap: '8px',
              flexDirection: 'column',
              width: 'auto',
              alignItems: 'center'
            }}>
              <a
                href="https://wa.me/420775181107"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '11px',
                  fontWeight: 400,
                  padding: '8px 16px',
                  border: '1px solid #000',
                  borderRadius: '4px',
                  textDecoration: 'none',
                  color: '#000',
                  textTransform: 'uppercase',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '40px',
                  whiteSpace: 'nowrap'
                }}
              >
                WHATSAPP +420 775 181 107
              </a>
              <a
                href="tel:+420775181107"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '11px',
                  fontWeight: 400,
                  padding: '8px 16px',
                  border: '1px solid #000',
                  borderRadius: '4px',
                  textDecoration: 'none',
                  color: '#000',
                  textTransform: 'uppercase',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '40px',
                  whiteSpace: 'nowrap'
                }}
              >
                ZAVOLEJTE NÁM +420 775 181 107
              </a>
            </div>
          </div>

          <div style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              alignItems: 'center'
            }}>
              <h3 style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 700,
                margin: '0',
                color: '#000',
                textTransform: 'uppercase',
                letterSpacing: '0.03em'
              }}>
                BEZPEČNÁ PLATBA A RYCHLÉ DORUČENÍ
              </h3>
              <p style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '11px',
                fontWeight: 400,
                margin: '0',
                color: '#000',
                lineHeight: '1.3'
              }}>
                Využijte bezpečnou platbu přes GoPay nebo Apple Pay
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <style>{`
        @media (max-width: 767px) {
          .footer-container {
            display: none !important;
          }
        }
        @media (min-width: 768px) {
          .md\\:hidden {
            display: none !important;
          }
        }
      `}</style>
      <div className="min-h-screen bg-white flex flex-col relative">
        <div className="flex-1 flex flex-col relative w-full">
          {/* Vertical lines at product edges (1426px wide, centered) - touch footer top */}
          <div className="hidden md:block" style={{
            position: 'absolute',
            left: '50%',
            marginLeft: '-713px',
            top: 0,
            bottom: 0,
            width: '1px',
            backgroundColor: '#000',
            zIndex: 5,
            pointerEvents: 'none'
          }} />
          <div className="hidden md:block" style={{
            position: 'absolute',
            left: '50%',
            marginLeft: '713px',
            top: 0,
            bottom: 0,
            width: '1px',
            backgroundColor: '#000',
            zIndex: 5,
            pointerEvents: 'none'
          }} />

          <div className="w-full md:w-[1426px]" style={{ position: 'relative', margin: '0 auto', height: '226px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px' }}>
            <h1 className="text-center uppercase" style={{
              fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '22px',
              fontWeight: 700,
              lineHeight: '22px',
              letterSpacing: '0.03em',
              fontStretch: 'condensed',
              margin: 0
            }}>
              NÁKUPNÍ KOŠÍK
            </h1>
          </div>

          <div className="w-full md:w-[1426px]" style={{
            position: 'relative',
            margin: '0 auto',
            height: '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            padding: '0 16px',
            overflow: 'visible',
            zIndex: 10,
            width: '100%'
          }}>
            <div className="group" style={{ position: 'relative', zIndex: 2 }}>
              <Link
                href="/ulozeno"
                className="whitespace-nowrap uppercase tracking-tight font-normal text-sm"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '12px',
                  fontWeight: 400,
                  lineHeight: '19.6px',
                  color: '#000',
                  textDecoration: 'none',
                  padding: '0 8px',
                  display: 'block'
                }}
              >
                ULOŽENÉ POLOŽKY ({savedIds.length})
              </Link>
              <div
                className="absolute pointer-events-none"
                style={{
                  inset: '-4px',
                  border: '1px solid #000000',
                  borderRadius: '4px',
                  opacity: isKosik ? 0 : 1
                }}
              />
            </div>
            <div className="group" style={{ position: 'relative', zIndex: 2 }}>
              <div
                className="whitespace-nowrap uppercase tracking-tight font-normal text-sm"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '12px',
                  fontWeight: 400,
                  lineHeight: '19.6px',
                  color: '#000',
                  padding: '0 8px',
                  display: 'block'
                }}
              >
                KOŠÍK ({cartItemCount})
              </div>
              <div
                className="absolute pointer-events-none"
                style={{
                  inset: '-4px',
                  border: '1px solid #000000',
                  borderRadius: '4px',
                  opacity: isKosik ? 1 : 0
                }}
              />
            </div>
          </div>

          <div className="flex-1 flex justify-center w-full" style={{ marginBottom: '40px' }}>
            <div style={{ position: 'relative', margin: '0 auto', padding: '0', boxSizing: 'border-box', width: '100%', maxWidth: '1426px' }}>
              {items.map((item, index) => (
                <CartLineItem
                  key={`${item.productId}-${item.size}`}
                  productId={item.productId}
                  name={item.name}
                  price={item.price}
                  image={item.image}
                  slug={item.slug}
                  color={item.color}
                  size={item.size}
                  quantity={item.quantity}
                  category={item.category}
                  isMadeToOrder={item.isMadeToOrder}
                  layout="page"
                  isFirstItem={index === 0}
                  isSavingForLater={savingItem === item.productId}
                  onUpdateQuantity={updateQuantity}
                  onRemove={handleOpenDeleteModal}
                  onSaveForLater={() => handleSaveForLater(item)}
                />
              ))}
            </div>
          </div>

          {items.length > 0 && (
            <div className="flex flex-col md:hidden" style={{
              width: '100%',
              padding: '16px',
              boxSizing: 'border-box',
              backgroundColor: '#fff',
              borderTop: '1px solid #000',
              borderBottom: '1px solid #000',
              gap: '16px',
              display: 'flex',
              flexDirection: 'column'
            }}>
              <h2 style={{
                margin: '0',
                fontSize: '13.5px',
                lineHeight: '16px',
                fontWeight: 400,
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                color: '#000'
              }}>
                <button
                  onClick={() => {
                    setShowPromoCode(!showPromoCode);
                    if (!showPromoCode) {
                      setTimeout(() => {
                        const input = document.getElementById('promo-code-input-mobile') as HTMLInputElement;
                        if (input) input.focus();
                      }, 0);
                    }
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '0',
                    fontSize: '13.5px',
                    lineHeight: '16px',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    color: '#000',
                    cursor: 'pointer',
                    fontWeight: 400,
                    textDecoration: 'underline',
                    textAlign: 'left',
                    whiteSpace: 'normal'
                  }}
                >
                  Máte slevový kód?
                </button>
              </h2>

              {/* Promo Code Form - Collapsible Mobile */}
              {showPromoCode && (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  paddingBottom: '12px',
                  borderBottom: '1px solid #000'
                }}>
                  <label style={{
                    fontSize: '11px',
                    lineHeight: '14px',
                    color: '#757575',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontWeight: 400,
                    marginBottom: '0',
                    whiteSpace: 'nowrap'
                  }}>
                    Slevový kód*
                  </label>
                  <div style={{
                    display: 'flex',
                    gap: '8px',
                    flexDirection: 'column'
                  }}>
                    <input
                      id="promo-code-input-mobile"
                      type="text"
                      value={promoCode}
                      onChange={(e) => handlePromoInputChange(e.target.value)}
                      placeholder="zadejte kód"
                      style={{
                        width: '100%',
                        height: '36px',
                        padding: '0 12px',
                        border: '1px solid #000',
                        borderRadius: '3px',
                        outline: 'none',
                        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '12px',
                        fontWeight: 400,
                        color: '#000',
                        backgroundColor: '#fff',
                        boxSizing: 'border-box'
                      }}
                    />
                    <button
                      onClick={handleApplyPromoCode}
                      disabled={!promoCode.trim()}
                      style={{
                        width: '100%',
                        height: '36px',
                        border: 'none',
                        borderRadius: '3px',
                        backgroundColor: promoCode.trim() ? '#000' : '#e6e6e6',
                        color: promoCode.trim() ? '#fff' : '#999',
                        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '10.5px',
                        fontWeight: 400,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        cursor: promoCode.trim() ? 'pointer' : 'not-allowed',
                        transition: 'all 0.2s ease',
                        padding: '0'
                      }}
                      onMouseEnter={(e) => {
                        if (promoCode.trim()) {
                          (e.currentTarget as HTMLElement).style.backgroundColor = '#333';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (promoCode.trim()) {
                          (e.currentTarget as HTMLElement).style.backgroundColor = '#000';
                        }
                      }}
                    >
                      Uplatnit
                    </button>
                    {promoError && (
                      <p style={{ color: '#d00', fontSize: '11px', margin: '4px 0 0', fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}>
                        {promoError}
                      </p>
                    )}
                    {promoSuccess && (
                      <p style={{ color: '#16a34a', fontSize: '11px', margin: '4px 0 0', fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}>
                        {promoSuccess}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}>
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  {discountAmount > 0 && (
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '11.5px',
                      color: '#16a34a',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      fontWeight: 500
                    }}>
                      <span>Sleva</span>
                      <span>-{discountAmount.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })} Kč</span>
                    </div>
                  )}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '11.5px',
                    color: '#000',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    fontWeight: 400
                  }}>
                    <span>Cena za dopravu</span>
                    <span>{shippingCost === 0 ? 'Zdarma' : `${shippingCost} Kč`}</span>
                  </div>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '13px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.03em',
                    color: '#000'
                  }}>
                    <span>Předpokládaná cena</span>
                    <span>{finalPrice.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })} Kč</span>
                  </div>
                </div>

                <AnimatedButton
                  text={`PŘEJÍT K POKLADNĚ (${items.length})`}
                  onClick={() => goToCheckout('/pokladna')}
                  type="button"
                  style={{
                    width: '100%',
                    height: '40px',
                    backgroundColor: '#000',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: 400,
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    color: '#fff',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif'
                  }}
                />

                <button
                  onClick={() => goToCheckout('/pokladna?payment=gopay')}
                  style={{
                    width: '100%',
                    padding: '12px',
                    backgroundColor: '#fff',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: 400,
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    color: '#000',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    minHeight: '40px',
                    lineHeight: '1.2',
                    boxSizing: 'border-box'
                  }}
                >
                  <img src="https://cdnweb.fakturoid.cz/images/articles/2015/10/gopay-logo.png" alt="GoPay" style={{ height: '18px', width: 'auto', objectFit: 'contain', flexShrink: 0 }} />
                  GOPAY
                </button>
              </div>
            </div>
          )}

          {items.length > 0 && (
            <div className="hidden md:flex sticky bottom-0 z-50" style={{
              width: '100%',
              justifyContent: 'center',
              padding: '0',
              boxSizing: 'border-box',
              backgroundColor: '#fff',
              flexDirection: 'column',
              position: 'relative'
            }}>
              {/* Top border line 1426px wide */}
              <div style={{
                position: 'absolute',
                top: '0',
                left: '50%',
                transform: 'translateX(-50%)',
                width: '1426px',
                height: '1px',
                backgroundColor: '#000',
                zIndex: 10
              }} />

              {/* Left vertical line */}
              <div style={{
                position: 'absolute',
                left: '50%',
                marginLeft: '-713px',
                top: 0,
                bottom: 0,
                width: '1px',
                backgroundColor: '#000',
                zIndex: 8
              }} />

              {/* Right vertical line */}
              <div style={{
                position: 'absolute',
                left: '50%',
                marginLeft: '713px',
                top: 0,
                bottom: 0,
                width: '1px',
                backgroundColor: '#000',
                zIndex: 8
              }} />

              {/* Price Section */}
              <div style={{
                borderBottom: '1px solid #000',
                width: '1426px',
                boxSizing: 'border-box',
                margin: '0 auto',
                position: 'relative',
                zIndex: 9,
                padding: '20px 12px 20px 24px'
              }}>
                <h2 style={{
                  margin: '0',
                  fontSize: '13.5px',
                  lineHeight: '16px',
                  fontWeight: 400,
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  color: '#000'
                }}>
                  <button
                    onClick={() => {
                      setShowPromoCode(!showPromoCode);
                      if (!showPromoCode) {
                        setTimeout(() => {
                          const input = document.getElementById('promo-code-input') as HTMLInputElement;
                          if (input) input.focus();
                        }, 0);
                      }
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '0',
                      fontSize: '13.5px',
                      lineHeight: '16px',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      color: '#000',
                      cursor: 'pointer',
                      fontWeight: 400,
                      textDecoration: 'underline',
                      textAlign: 'left',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Máte slevový kód?
                  </button>
                </h2>

                {/* Promo Code Form - Collapsible */}
                {showPromoCode && (
                  <div style={{
                    width: '66.6%',
                    maxWidth: '858px',
                    margin: '19px auto 0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}>
                    <label style={{
                      fontSize: '11px',
                      lineHeight: '14px',
                      color: '#757575',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontWeight: 400,
                      marginBottom: '4px',
                      whiteSpace: 'nowrap'
                    }}>
                      Slevový kód*
                    </label>
                    <div style={{
                      display: 'flex',
                      gap: '8px'
                    }}>
                      <input
                        id="promo-code-input"
                        type="text"
                        value={promoCode}
                        onChange={(e) => handlePromoInputChange(e.target.value)}
                        placeholder="zadejte kód"
                        style={{
                          flex: '1',
                          minWidth: '0',
                          height: '36px',
                          padding: '0 12px',
                          border: '1px solid #000',
                          borderRadius: '3px',
                          outline: 'none',
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '12px',
                          fontWeight: 400,
                          color: '#000',
                          backgroundColor: '#fff'
                        }}
                      />
                      <button
                        onClick={handleApplyPromoCode}
                        disabled={!promoCode.trim()}
                        style={{
                          width: '65px',
                          height: '36px',
                          border: 'none',
                          borderRadius: '3px',
                          backgroundColor: promoCode.trim() ? '#000' : '#e6e6e6',
                          color: promoCode.trim() ? '#fff' : '#999',
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '10.5px',
                          fontWeight: 400,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          cursor: promoCode.trim() ? 'pointer' : 'not-allowed',
                          transition: 'all 0.2s ease',
                          padding: '0',
                          whiteSpace: 'nowrap'
                        }}
                        onMouseEnter={(e) => {
                          if (promoCode.trim()) {
                            (e.currentTarget as HTMLElement).style.backgroundColor = '#333';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (promoCode.trim()) {
                            (e.currentTarget as HTMLElement).style.backgroundColor = '#000';
                          }
                        }}
                      >
                        Uplatnit
                      </button>
                    </div>
                    {promoError && (
                      <p style={{ color: '#d00', fontSize: '11px', margin: '4px 0 0', fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}>
                        {promoError}
                      </p>
                    )}
                    {promoSuccess && (
                      <p style={{ color: '#16a34a', fontSize: '11px', margin: '4px 0 0', fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}>
                        {promoSuccess}
                      </p>
                    )}
                  </div>
                )}

                {discountAmount > 0 && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '11.5px',
                    lineHeight: '16px',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontWeight: 500,
                    marginTop: '20px',
                    paddingRight: '12px',
                    color: '#16a34a'
                  }}>
                    <span>Sleva</span>
                    <span>-{discountAmount.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}&nbsp;Kč</span>
                  </div>
                )}

                {/* Shipping Price Line */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '11.5px',
                  lineHeight: '16px',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontWeight: 400,
                  marginTop: discountAmount > 0 ? '10px' : '38px',
                  paddingRight: '12px',
                  color: '#000'
                }}>
                  <span>Cena za dopravu</span>
                  <span>{shippingCost === 0 ? 'Zdarma' : `${shippingCost}\u00A0Kč`}</span>
                </div>

                {/* Total Price Line */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '13px',
                  lineHeight: '16px',
                  letterSpacing: '0.03em',
                  textTransform: 'uppercase',
                  fontFamily: 'BB-Condensed-Bold, "Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontWeight: 700,
                  marginTop: '10px',
                  paddingRight: '12px',
                  color: '#000'
                }}>
                  <span>Předpokládaná cena</span>
                  <span>{finalPrice.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}&nbsp;Kč</span>
                </div>

                {/* Note */}
                <p style={{
                  margin: '30px 0 0',
                  textAlign: 'center',
                  fontSize: '11.5px',
                  lineHeight: '14px',
                  color: '#757575',
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontWeight: 400
                }}>
                  Bezpečně zaplatíte kartou (Visa, Mastercard, Amex), Apple Pay, Google Pay nebo PayPal.
                </p>
              </div>

              {/* Payment Section */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '24px',
                width: '1426px',
                boxSizing: 'border-box',
                alignItems: 'center',
                margin: '0 auto',
                position: 'relative',
                zIndex: 9
              }}>
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  alignItems: 'center',
                  width: '100%'
                }}>
                  <AnimatedButton
                    text={`PŘEJÍT K POKLADNĚ (${items.length})`}
                    onClick={() => goToCheckout('/pokladna')}
                    type="button"
                    style={{
                      width: '100%',
                      maxWidth: '748px',
                      height: '40px',
                      backgroundColor: '#000',
                      border: '1px solid #000',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: 400,
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                      color: '#fff',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif'
                    }}
                  />

                  <button
                    onClick={() => goToCheckout('/pokladna?payment=gopay')}
                    style={{
                      width: '100%',
                      maxWidth: '748px',
                      height: '40px',
                      backgroundColor: '#fff',
                      border: '1px solid #000',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: 400,
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                      color: '#000',
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      transition: 'all 0.2s ease',
                      padding: '0'
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#f5f5f5'; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#fff'; }}
                  >
                    <img src="https://cdnweb.fakturoid.cz/images/articles/2015/10/gopay-logo.png" alt="GoPay" style={{ height: '20px', width: 'auto', objectFit: 'contain', flexShrink: 0 }} />
                    GOPAY
                  </button>
                </div>

                <p style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '9px',
                  fontWeight: 400,
                  color: '#666',
                  lineHeight: '1.3',
                  margin: '8px 0 0 0',
                  textAlign: 'center',
                  maxWidth: '748px'
                }}>
                  Odesláním této objednávky souhlasíte s našimi{' '}
                  <a href="https://www.ufosport.cz/faq" target="_blank" rel="noopener noreferrer" style={{ color: '#000', textDecoration: 'underline' }}>
                    všeobecnými obchodními podmínkami
                  </a>
                  , <a href="https://www.ufosport.cz/pravni-informace" target="_blank" rel="noopener noreferrer" style={{ color: '#000', textDecoration: 'underline' }}>
                    podmínkami používání webu
                  </a>
                  {' '}a{' '}
                  <a href="https://help.gopay.com/cs/" target="_blank" rel="noopener noreferrer" style={{ color: '#000', textDecoration: 'underline' }}>
                    obchodními podmínkami GoPay
                  </a>
                  .
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Custom White Footer */}
        <div className="footer-container hidden md:flex" style={{
          position: 'relative',
          left: 0,
          right: 0,
          width: '100%',
          backgroundColor: '#fff',
          borderTop: '1px solid #000',
          zIndex: 1,
          height: '328px',
          display: 'flex',
          flexDirection: 'row',
          padding: '24px 0',
          boxSizing: 'border-box'
        }}>
          <div className="footer-section" style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <h3 style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              margin: '0',
              color: '#000'
            }}>
              BEZPEČNĚ PŘIJÍMÁME
            </h3>
            <div style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              justifyContent: 'center',
              flexWrap: 'wrap'
            }}>
              <img src="/payment-methods.jpg" alt="Payment Methods" style={{ height: '96px', width: 'auto' }} />
            </div>
          </div>

          <div className="footer-section" style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <h3 style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              margin: '0',
              color: '#000'
            }}>
              ZÁKAZNICKÁ PODPORA
            </h3>
            <p style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: '11px',
              fontWeight: 400,
              margin: '0 0 8px 0',
              color: '#000',
              lineHeight: '1.3'
            }}>
              Naše zákaznická podpora je vám k dispozici od Pondělí do Soboty 9:30 - 19:00
            </p>
            <div style={{
              display: 'flex',
              gap: '8px',
              flexDirection: 'column',
              width: 'auto',
              alignItems: 'center'
            }}>
              <a
                href="https://wa.me/420775181107"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '11px',
                  fontWeight: 400,
                  padding: '8px 16px',
                  border: '1px solid #000',
                  borderRadius: '4px',
                  textDecoration: 'none',
                  color: '#000',
                  textTransform: 'uppercase',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '40px',
                  whiteSpace: 'nowrap'
                }}
              >
                WHATSAPP +420 775 181 107
              </a>
              <a
                href="tel:+420775181107"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '11px',
                  fontWeight: 400,
                  padding: '8px 16px',
                  border: '1px solid #000',
                  borderRadius: '4px',
                  textDecoration: 'none',
                  color: '#000',
                  textTransform: 'uppercase',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '40px',
                  whiteSpace: 'nowrap'
                }}
              >
                ZAVOLEJTE NÁM +420 775 181 107
              </a>
            </div>
          </div>

          <div style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            textAlign: 'center',
            gap: '12px',
            paddingLeft: '24px',
            paddingRight: '24px'
          }}>
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              alignItems: 'center'
            }}>
              <h3 style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 700,
                margin: '0',
                color: '#000',
                textTransform: 'uppercase',
                letterSpacing: '0.03em'
              }}>
                BEZPEČNÁ PLATBA A RYCHLÉ DORUČENÍ
              </h3>
              <p style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '11px',
                fontWeight: 400,
                margin: '0',
                color: '#000',
                lineHeight: '1.3'
              }}>
                Využijte bezpečnou platbu přes GoPay nebo Apple Pay
              </p>
            </div>
          </div>
        </div>

        {items.length > 0 && (
          <div className="flex flex-col md:hidden w-full">
            <div style={{
              width: '100%',
              padding: '16px',
              borderTop: '1px solid #000',
              borderBottom: '1px solid #000',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              alignItems: 'center'
            }}>
              <h3 style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.03em',
                margin: '0',
                color: '#000',
                textAlign: 'center'
              }}>
                BEZPEČNĚ PŘIJÍMÁME
              </h3>
              <div style={{
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                justifyContent: 'center',
                flexWrap: 'wrap'
              }}>
                <img src="/payment-methods.jpg" alt="Payment Methods" style={{ height: '80px', width: 'auto', maxWidth: '100%' }} />
              </div>
            </div>

            <div style={{
              width: '100%',
              padding: '16px',
              borderBottom: '1px solid #000',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <h3 style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.03em',
                margin: '0',
                color: '#000',
                textAlign: 'center'
              }}>
                ZÁKAZNICKÁ PODPORA
              </h3>
              <p style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '11px',
                fontWeight: 400,
                margin: '0 0 8px 0',
                color: '#000',
                lineHeight: '1.3',
                textAlign: 'center'
              }}>
                Naše zákaznická podpora je vám k dispozici od Pondělí do Soboty 9:30 - 19:00
              </p>
              <div style={{
                display: 'flex',
                gap: '8px',
                flexDirection: 'column',
                width: '100%'
              }}>
                <a
                  href="https://wa.me/420775181107"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '11px',
                    fontWeight: 400,
                    padding: '8px 12px',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    textDecoration: 'none',
                    color: '#000',
                    textTransform: 'uppercase',
                    backgroundColor: '#fff',
                    cursor: 'pointer',
                    display: 'block',
                    textAlign: 'center'
                  }}
                >
                  WHATSAPP
                </a>
                <a
                  href="tel:+420775181107"
                  style={{
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '11px',
                    fontWeight: 400,
                    padding: '8px 12px',
                    border: '1px solid #000',
                    borderRadius: '4px',
                    textDecoration: 'none',
                    color: '#000',
                    textTransform: 'uppercase',
                    backgroundColor: '#fff',
                    cursor: 'pointer',
                    display: 'block',
                    textAlign: 'center'
                  }}
                >
                  ZAVOLEJTE NÁM
                </a>
              </div>
            </div>

            <div style={{
              width: '100%',
              padding: '16px',
              borderBottom: '1px solid #000',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <h3 style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '12px',
                fontWeight: 700,
                margin: '0',
                color: '#000',
                textTransform: 'uppercase',
                textAlign: 'center',
                letterSpacing: '0.03em'
              }}>
                BEZPEČNÁ PLATBA A RYCHLÉ DORUČENÍ
              </h3>
              <p style={{
                fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                fontSize: '11px',
                fontWeight: 400,
                margin: '0',
                color: '#000',
                lineHeight: '1.3',
                textAlign: 'center'
              }}>
                {analyzeCartComposition(items).hasMadeToOrder
                  ? `Objednané kousky vyrábíme na míru a odesíláme do ${MADE_TO_ORDER_DEFAULTS.MADE_TO_ORDER_MAX_DAYS} dnů`
                  : 'Nakupujte bezpečně a my vám pošleme váš balíček ASAP'}
              </p>
            </div>
          </div>
        )}

        <DeleteConfirmModal
          isOpen={isDeleteModalOpen}
          onClose={handleCloseDeleteModal}
          onConfirm={handleConfirmDelete}
          productName={deleteItemData?.productName || ''}
          productSize={deleteItemData?.size || ''}
        />
      </div>
    </>
  );
}
