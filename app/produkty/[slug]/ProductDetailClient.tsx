'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCartStore } from '@/lib/cart-store';
import { useSavedProductsStore } from '@/lib/saved-products-store';
import { useRecentlyViewedStore } from '@/lib/recently-viewed-store';
import { ChevronDown, ChevronLeft, ChevronRight, Edit2, Save, X } from 'lucide-react';
import { getDeliveryDateRange } from '@/lib/delivery-date';
import {
  FREE_SHIPPING_THRESHOLD,
  PPL_PARCELSHOP_COST,
  ZASILKOVNA_COST,
  ZASILKOVNA_SK_COST,
} from '@/lib/shipping';
import SizeChart from '@/components/SizeChart';
import type { SizeChartType } from '@/components/SizeChart';
import { PreorderCountdownBlock } from '@/components/PreorderBadge';
import { MadeToOrderBox } from '@/components/MadeToOrderBox';
import {
  getMadeToOrderConfig,
  isMadeToOrderProduct,
  isMissingOrPlaceholder,
  MADE_TO_ORDER_CONTENT_MAP,
} from '@/lib/made-to-order';

export interface ProductDetailData {
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription?: string;
  price: number;
  category: string;
  color: string;
  images: string[];
  sizes: Record<string, number>;
  totalStock: number;
  productInfo?: string;
  sizeFit?: string;
  shippingInfo?: string;
  careInfo?: string;
  sizeChartType?: SizeChartType;
  sizeChartData?: any;
  productType?: string;
  productImage?: string;
  isPreorder?: boolean;
  preorderDeadline?: string | null;
  isMadeToOrder?: boolean;
}

export default function ProductDetailClient({
  initialProduct,
}: {
  initialProduct?: ProductDetailData | null;
}) {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const slug = params.slug as string;
  const sizeFromUrl = searchParams.get('size');
  const { data: session } = useSession();

  const [product, setProduct] = useState<ProductDetailData | null>(initialProduct || null);
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [sizeError, setSizeError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [selectedImage, setSelectedImage] = useState(0);
  const [isLoading, setIsLoading] = useState(!initialProduct);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  const [isSizeDropdownOpen, setIsSizeDropdownOpen] = useState(false);

  const [isEditMode, setIsEditMode] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [editedDescription, setEditedDescription] = useState('');
  const [editedShortDescription, setEditedShortDescription] = useState('');
  const [editedPrice, setEditedPrice] = useState('');
  const [editedColor, setEditedColor] = useState('');
  const [editedSizes, setEditedSizes] = useState<Record<string, number>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [showHeartAnimation, setShowHeartAnimation] = useState(false);
  const [showSizeChart, setShowSizeChart] = useState(false);

  const touchStartX = useRef<number | null>(null);

  const { addItem } = useCartStore();
  const { isSaved, addProduct, removeProduct } = useSavedProductsStore();
  const { addProduct: addRecentlyViewed } = useRecentlyViewedStore();

  const isAdmin = session?.user?.role === 'ADMIN';
  const mtoActive = isMadeToOrderProduct(product);
  const mtoConfig = getMadeToOrderConfig(product?.slug);

  const isCap =
    product?.productType === 'KŠILTOVKA SNAPBACK' ||
    product?.category === 'KŠILTOVKA SNAPBACK' ||
    /kšiltovka/i.test(product?.name || '') ||
    /snapback/i.test(product?.name || '');

  const isCD =
    product?.productType === 'CD' ||
    product?.category?.toUpperCase() === 'CD' ||
    (/^\s*cd\b/i.test(product?.name || '') && product?.productType !== 'TRIKO' && product?.productType !== 'MIKINA');

  const isSingleSize =
    isCap ||
    isCD ||
    product?.productType === 'TAŠKA' ||
    product?.productType === 'PLAKÁT' ||
    (Object.keys(product?.sizes || {}).length === 1 &&
      (Object.keys(product?.sizes || {})[0].toUpperCase() === 'ONE SIZE' ||
        Object.keys(product?.sizes || {})[0].toUpperCase() === 'ONE_SIZE' ||
        Object.keys(product?.sizes || {})[0].toUpperCase() === 'UNIVERZÁLNÍ VELIKOST'));

  useEffect(() => {
    if (product && isSingleSize) {
      const sizes = Object.entries(product.sizes);
      if (sizes.length > 0) {
        setSelectedSize(sizes[0][0]);
      } else {
        setSelectedSize('ONE_SIZE');
      }
      setSizeError('');
    }
  }, [product, isSingleSize]);

  useEffect(() => {
    if (initialProduct && initialProduct.slug === slug) {
      setProduct(initialProduct);
      setIsLoading(false);
      addRecentlyViewed({
        id: initialProduct.id,
        name: initialProduct.name,
        slug: initialProduct.slug,
        price: Number(initialProduct.price),
        image: initialProduct.images[0],
      });
      return;
    }
    fetchProduct();
  }, [slug]);

  useEffect(() => {
    if (product && sizeFromUrl && product.sizes[sizeFromUrl] !== undefined) {
      setSelectedSize(sizeFromUrl);
      setSizeError('');
    }
  }, [product, sizeFromUrl]);

  const fetchProduct = async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/products/${slug}`);
      if (response.ok) {
        const data = await response.json();
        setProduct(data);
        addRecentlyViewed({
          id: data.id,
          name: data.name,
          slug: data.slug,
          price: Number(data.price),
          image: data.images[0],
        });
      } else {
        setProduct(null);
      }
    } catch (error) {
      console.error('Error fetching product:', error);
      setProduct(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddToCart = () => {
    if (!selectedSize || !product) {
      setSizeError('Vyberte prosím velikost.');
      return;
    }
    setSizeError('');

    addItem({
      productId: product.id,
      name: product.name,
      slug: product.slug,
      size: selectedSize,
      quantity,
      price: Number(product.price),
      image: product.productImage || product.images[0],
      color: product.color,
      category: product.category,
      isMadeToOrder: mtoActive,
    });

    setShowConfirmation(true);
    setTimeout(() => {
      router.push('/kosik');
    }, 500);
  };

  const toggleSaved = async () => {
    if (!product) return;
    const currentlySaved = isSaved(product.id);
    setShowHeartAnimation(true);

    if (currentlySaved) {
      removeProduct(product.id);
    } else {
      addProduct(product.id);
    }

    if (session?.user) {
      try {
        if (currentlySaved) {
          await fetch(`/api/saved-products?productId=${product.id}`, { method: 'DELETE' });
        } else {
          await fetch('/api/saved-products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: product.id }),
          });
        }
      } catch (error) {
        console.error('Error syncing saved product:', error);
      }
    }

    setTimeout(() => setShowHeartAnimation(false), 400);
  };

  const toggleSection = (section: string) => {
    setExpandedSection(expandedSection === section ? null : section);
  };

  const handleEditClick = () => {
    if (!product) return;
    setEditedName(product.name);
    setEditedDescription(product.description);
    setEditedShortDescription(product.shortDescription || '');
    setEditedPrice(product.price.toString());
    setEditedColor(product.color);
    setEditedSizes(product.sizes);
    setIsEditMode(true);
  };

  const handleCancelEdit = () => {
    setIsEditMode(false);
  };

  const handleSaveEdit = async () => {
    if (!product) return;
    setIsSaving(true);
    try {
      const response = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editedName,
          description: editedDescription,
          shortDescription: editedShortDescription,
          price: parseFloat(editedPrice),
          color: editedColor,
          sizes: editedSizes,
        }),
      });

      if (response.ok) {
        const updatedProduct = await response.json();
        setProduct(updatedProduct);
        setIsEditMode(false);
        alert('Produkt byl úspěšně upraven');
      } else {
        alert('Chyba při ukládání změn');
      }
    } catch (error) {
      console.error('Error saving product:', error);
      alert('Chyba při ukládání změn');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSizeStockChange = (size: string, newStock: number) => {
    setEditedSizes((prev) => ({
      ...prev,
      [size]: newStock,
    }));
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-sm">Načítání...</p>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-sm">Produkt nenalezen</p>
      </div>
    );
  }

  const sizes = Object.entries(product.sizes || {});

  const goToPreviousImage = () => {
    setSelectedImage((prev) => (prev === 0 ? product.images.length - 1 : prev - 1));
  };

  const goToNextImage = () => {
    setSelectedImage((prev) => (prev === product.images.length - 1 ? 0 : prev + 1));
  };

  // Resolve per-product accordion data cleanly, never leaking internal [DOPLNIT] placeholders
  const contentMeta = MADE_TO_ORDER_CONTENT_MAP[product.slug] || {};
  const rawProductInfo = !isMissingOrPlaceholder(product.productInfo)
    ? product.productInfo
    : !isMissingOrPlaceholder(contentMeta.productInfo)
    ? contentMeta.productInfo
    : null;
  const rawDescription = !isMissingOrPlaceholder(product.description) ? product.description : null;
  // For made-to-order products, show INFORMACE O PRODUKTU if explicit productInfo exists OR description has genuine product specs (not just repeating product name)
  const hasGenuineDescription =
    Boolean(rawDescription) &&
    (!mtoActive ||
      rawDescription!.length > 45 ||
      rawDescription!.toLowerCase().trim() !== product.name.toLowerCase().trim());
  const showInfoAccordion = !mtoActive || Boolean(rawProductInfo) || hasGenuineDescription;

  const rawSizeFit = !isMissingOrPlaceholder(product.sizeFit)
    ? product.sizeFit
    : !isMissingOrPlaceholder(contentMeta.sizeFit)
    ? contentMeta.sizeFit
    : null;
  const showSizeFitAccordion = !mtoActive || Boolean(rawSizeFit) || Boolean(product.sizeChartType) || isCap;

  const rawCareInfo = !isMissingOrPlaceholder(product.careInfo)
    ? product.careInfo
    : !isMissingOrPlaceholder(contentMeta.careInfo)
    ? contentMeta.careInfo
    : null;
  const showCareAccordion = !mtoActive || Boolean(rawCareInfo);

  return (
    <div className="bg-white">
      <div className="flex flex-col md:flex-row">
        {/* Mobile Image Carousel - touch swipe + thumbnails */}
        <div className="block md:hidden w-full relative">
          <div
            className="relative aspect-square"
            onTouchStart={(e) => {
              touchStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null || product.images.length <= 1) return;
              const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
              const delta = endX - touchStartX.current;
              touchStartX.current = null;
              if (Math.abs(delta) > 40) {
                if (delta < 0) goToNextImage();
                else goToPreviousImage();
              }
            }}
          >
            <img
              src={product.images[selectedImage]}
              alt={`${product.name} ${selectedImage + 1}`}
              loading={selectedImage === 0 ? 'eager' : 'lazy'}
              decoding="async"
              className="w-full h-full object-cover"
            />

            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShowHeartAnimation(true);
                toggleSaved();
                setTimeout(() => setShowHeartAnimation(false), 600);
              }}
              aria-label={isSaved(product.id) ? 'Odebrat z uložených' : 'Uložit produkt'}
              className={`absolute heart-icon-pdp ${showHeartAnimation ? 'liked' : ''}`}
              style={{ top: '12px', right: '12px', width: '28px', height: '28px' }}
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill={isSaved(product.id) ? 'black' : 'white'}
                stroke="black"
                strokeWidth="1.75"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                />
              </svg>
            </button>

            {product.images.length > 1 && (
              <>
                <button
                  onClick={goToPreviousImage}
                  aria-label="Předchozí obrázek"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/80 hover:bg-white flex items-center justify-center transition-colors"
                  style={{ borderRadius: '50%' }}
                >
                  <ChevronLeft size={24} strokeWidth={1.5} />
                </button>
                <button
                  onClick={goToNextImage}
                  aria-label="Další obrázek"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/80 hover:bg-white flex items-center justify-center transition-colors"
                  style={{ borderRadius: '50%' }}
                >
                  <ChevronRight size={24} strokeWidth={1.5} />
                </button>
              </>
            )}
          </div>

          {/* Mobile thumbnail strip when multiple images exist */}
          {product.images.length > 1 && (
            <div className="flex gap-2 px-3 py-2 overflow-x-auto border-b border-black bg-white">
              {product.images.map((img, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => setSelectedImage(index)}
                  aria-label={`Obrázek ${index + 1}`}
                  className={`flex-shrink-0 w-14 h-14 border ${
                    index === selectedImage ? 'border-black border-2' : 'border-gray-300'
                  } overflow-hidden bg-white`}
                >
                  <img
                    src={img}
                    alt={`${product.name} náhled ${index + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop Images - hidden on mobile */}
        <div className="hidden md:block w-1/2 border-r border-black">
          <div className="space-y-2">
            {product.images.map((image, index) => (
              <div key={index} className="w-full relative">
                <img
                  src={image}
                  alt={`${product.name} ${index + 1}`}
                  loading={index === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  className="w-full object-cover"
                />
                {index === 0 && (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowHeartAnimation(true);
                      toggleSaved();
                      setTimeout(() => setShowHeartAnimation(false), 600);
                    }}
                    aria-label={isSaved(product.id) ? 'Odebrat z uložených' : 'Uložit produkt'}
                    className={`absolute heart-icon-pdp ${showHeartAnimation ? 'liked' : ''}`}
                    style={{ top: '4px', right: '4px', width: '22px', height: '22px' }}
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill={isSaved(product.id) ? 'black' : 'white'}
                      stroke="black"
                      strokeWidth="1.75"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                      />
                    </svg>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="w-full md:w-1/2 md:sticky md:top-[44px] md:self-start md:h-screen md:overflow-y-auto">
          <div
            className="flex flex-col justify-center px-4 pt-6 md:pt-16"
            style={{
              paddingLeft: 'max(16px, min(32px, 4vw))',
              paddingRight: 'max(16px, min(48px, 6vw))',
            }}
          >
            {isAdmin && !isEditMode && (
              <button
                onClick={handleEditClick}
                className="flex items-center justify-center gap-2 mb-4 px-4 py-2 border border-black hover:bg-black hover:text-white transition-colors"
                style={{
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: '12px',
                  fontWeight: 400,
                }}
              >
                <Edit2 size={14} />
                Upravit produkt
              </button>
            )}

            {isEditMode ? (
              <>
                <input
                  type="text"
                  value={editedName}
                  onChange={(e) => setEditedName(e.target.value)}
                  className="uppercase border border-black px-3 py-2 mb-2"
                  style={{
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '16px',
                    fontWeight: 700,
                    letterSpacing: '0.05em',
                    textAlign: 'center',
                  }}
                />
                <input
                  type="number"
                  value={editedPrice}
                  onChange={(e) => setEditedPrice(e.target.value)}
                  className="border border-black px-3 py-2 mb-4"
                  style={{
                    fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '14px',
                    fontWeight: 400,
                    textAlign: 'center',
                  }}
                />
              </>
            ) : (
              <>
                <h1
                  className="uppercase"
                  style={{
                    fontFamily: '"Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '14px',
                    fontWeight: 700,
                    letterSpacing: '0.03em',
                    lineHeight: '1.4',
                    marginBottom: '4px',
                    textAlign: 'center',
                    fontStretch: 'condensed',
                  }}
                >
                  {product.name}
                </h1>

                <p
                  style={{
                    fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: '14px',
                    fontWeight: 400,
                    textAlign: 'center',
                    marginBottom: '4px',
                  }}
                >
                  {product.price} Kč
                </p>

                {product.shortDescription && (
                  <p
                    style={{
                      fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '14px',
                      fontWeight: 400,
                      textAlign: 'center',
                      marginBottom: '8px',
                    }}
                  >
                    {product.shortDescription}
                  </p>
                )}
              </>
            )}

            {isEditMode && (
              <div style={{ marginBottom: '32px', width: '100%' }}>
                <label className="block mb-2" style={{ fontSize: '12px', fontWeight: 500 }}>
                  Barva:
                </label>
                <input
                  type="text"
                  value={editedColor}
                  onChange={(e) => setEditedColor(e.target.value)}
                  className="w-full border border-black px-3 py-2 mb-4"
                  style={{ fontSize: '14px' }}
                />

                <label className="block mb-2" style={{ fontSize: '12px', fontWeight: 500 }}>
                  Krátký popis (zobrazen pod cenou):
                </label>
                <textarea
                  value={editedShortDescription}
                  onChange={(e) => setEditedShortDescription(e.target.value)}
                  className="w-full border border-black px-3 py-2 mb-4"
                  rows={2}
                  style={{ fontSize: '14px' }}
                />

                <label className="block mb-2" style={{ fontSize: '12px', fontWeight: 500 }}>
                  Podrobný popis:
                </label>
                <textarea
                  value={editedDescription}
                  onChange={(e) => setEditedDescription(e.target.value)}
                  className="w-full border border-black px-3 py-2 mb-4"
                  rows={4}
                  style={{ fontSize: '14px' }}
                />

                <label className="block mb-2" style={{ fontSize: '12px', fontWeight: 500 }}>
                  Velikosti a skladové zásoby:
                </label>
                <div className="grid grid-cols-2 gap-2 mb-4">
                  {Object.entries(editedSizes).map(([size, stock]) => (
                    <div key={size} className="flex items-center gap-2 border border-black p-2">
                      <span className="font-medium" style={{ width: '60px' }}>
                        {size}:
                      </span>
                      <input
                        type="number"
                        value={stock}
                        onChange={(e) => handleSizeStockChange(size, parseInt(e.target.value) || 0)}
                        className="flex-1 border border-gray-300 px-2 py-1"
                        min="0"
                        style={{ fontSize: '14px' }}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={handleSaveEdit}
                    disabled={isSaving}
                    className="flex-1 bg-black text-white px-4 py-3 hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"
                    style={{
                      fontFamily: '"Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '16px',
                      fontWeight: 700,
                      letterSpacing: '0.03em',
                      textTransform: 'uppercase',
                      fontStretch: 'condensed',
                    }}
                  >
                    <Save size={16} />
                    {isSaving ? 'Ukládání...' : 'Uložit změny'}
                  </button>
                  <button
                    onClick={handleCancelEdit}
                    disabled={isSaving}
                    className="flex-1 bg-white text-black px-4 py-3 border border-black hover:bg-gray-100 transition-colors flex items-center justify-center gap-2"
                    style={{
                      fontFamily: '"Helvetica Neue Condensed Bold", "Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '16px',
                      fontWeight: 700,
                      letterSpacing: '0.03em',
                      textTransform: 'uppercase',
                      fontStretch: 'condensed',
                    }}
                  >
                    <X size={16} />
                    Zrušit
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
              <div className="w-full md:w-[36vw] border-t border-black mt-1"></div>

              {!isEditMode && (
                <>
                  {/* Made-to-Order status box OR Preorder box */}
                  {mtoActive ? (
                    <div className="w-full md:w-[36vw] mt-5">
                      <MadeToOrderBox slug={product.slug} />
                    </div>
                  ) : product.isPreorder && product.preorderDeadline ? (
                    <div className="w-full md:w-[36vw] mt-5">
                      <PreorderCountdownBlock
                        deadline={product.preorderDeadline}
                        deliveryEstimate="18.–23. 12."
                      />
                    </div>
                  ) : null}

                  {/* Delivery estimate text below box ONLY for non-made-to-order items (MadeToOrderBox renders it once inside) */}
                  {!mtoActive && (() => {
                    let isOnOrder = false;
                    if (selectedSize && product?.sizes[selectedSize]) {
                      const stock = product.sizes[selectedSize];
                      isOnOrder = !stock || Number(stock) === 0;
                    }
                    const delivery = product.isPreorder
                      ? { minDate: '18. 12.', maxDate: '23. 12.' }
                      : getDeliveryDateRange(isOnOrder);
                    return (
                      <p
                        className="w-full md:w-[36vw] text-center mt-5 mb-2"
                        style={{
                          fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '12px',
                          fontWeight: 400,
                          color: '#666666',
                        }}
                      >
                        Odhadované datum doručení: {delivery.minDate} - {delivery.maxDate}
                      </p>
                    );
                  })()}

                  {!isSingleSize && (
                    <div className={`relative w-full md:w-[36vw] ${mtoActive ? 'pt-4' : 'pt-3'} -mb-1`}>
                      <button
                        type="button"
                        onClick={() => setIsSizeDropdownOpen(!isSizeDropdownOpen)}
                        aria-expanded={isSizeDropdownOpen}
                        aria-haspopup="listbox"
                        className="w-full bg-white text-black flex items-center justify-center relative"
                        style={{
                          fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '14px',
                          fontWeight: 400,
                          letterSpacing: 'tight',
                          textTransform: 'uppercase',
                          padding: '10.67px 0',
                          textAlign: 'center',
                          border: sizeError ? '1px solid #dc2626' : '1px solid #000',
                          borderRadius: '4px',
                        }}
                      >
                        {selectedSize ? selectedSize.toUpperCase() : 'VYBERTE VELIKOST'}
                        <ChevronDown className="absolute right-3" size={16} strokeWidth={1} />
                      </button>

                      {isSizeDropdownOpen && (
                        <div
                          className="fixed inset-0 bg-black z-40 transition-opacity duration-300"
                          style={{ opacity: 0.5 }}
                          onClick={() => setIsSizeDropdownOpen(false)}
                        />
                      )}
                      <div
                        role="listbox"
                        className="absolute left-0 right-0 bg-white border border-black z-50 transform transition-transform duration-300 ease-in-out origin-top overflow-hidden"
                        style={{
                          borderRadius: '2px',
                          top: '100%',
                          transform: isSizeDropdownOpen ? 'scaleY(1)' : 'scaleY(0)',
                          transformOrigin: 'top',
                        }}
                      >
                        {sizes.map(([size, stock]) => {
                          const isAvailable = mtoActive || stock > 0;
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() => {
                                setSelectedSize(size);
                                setSizeError('');
                                setQuantity(1);
                                setIsSizeDropdownOpen(false);
                              }}
                              className={`w-full py-3 border-b border-black last:border-b-0 transition-colors ${
                                isAvailable ? 'hover:bg-black hover:text-white' : 'hover:bg-gray-100'
                              }`}
                              style={{
                                fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                                fontSize: '13px',
                                fontWeight: 400,
                                WebkitTextStroke: '0.5px rgba(255, 255, 255, 0.6)',
                                paintOrder: 'stroke fill',
                                color: isAvailable ? 'inherit' : '#999999',
                              }}
                            >
                              {size}
                              {!mtoActive && stock <= 0 && ' (Na objednání)'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {sizeError && (
                    <p
                      role="alert"
                      className="w-full md:w-[36vw] text-center mt-2"
                      style={{
                        fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '12px',
                        color: '#dc2626',
                        marginBottom: 0,
                      }}
                    >
                      {sizeError}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleAddToCart}
                    className={`w-full md:w-[36vw] bg-black text-white hover:bg-gray-800 transition-colors mt-3 ${
                      mtoActive ? 'mb-2' : 'mb-4'
                    }`}
                    style={{
                      fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontSize: '14px',
                      fontWeight: 400,
                      letterSpacing: 'tight',
                      textTransform: 'uppercase',
                      padding: '10.67px 0',
                      borderRadius: '4px',
                    }}
                  >
                    {mtoActive ? 'OBJEDNAT NA MÍRU' : 'PŘIDAT DO KOŠÍKU'}
                  </button>

                  {showConfirmation && (
                    <p className="w-full md:w-[36vw] text-center text-xs uppercase mb-2">
                      Přidáno do košíku — přesměrovávám…
                    </p>
                  )}

                  {mtoActive && (
                    <p
                      className="w-full md:w-[36vw] text-center mb-4"
                      style={{
                        fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '12px',
                        color: '#666666',
                        marginTop: 0,
                      }}
                    >
                      Výroba na objednávku · Odeslání do {mtoConfig.MADE_TO_ORDER_MAX_DAYS} dnů
                    </p>
                  )}

                  {/* "Jak to funguje" minimal 3-step strip for made-to-order items */}
                  {mtoActive && (
                    <div
                      className="w-full md:w-[36vw] border border-black bg-white mb-5"
                      style={{
                        fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '12px',
                        lineHeight: '1.5',
                      }}
                    >
                      <div
                        className="px-4 py-2.5 border-b border-black uppercase font-bold"
                        style={{
                          fontFamily: 'BB-CondBold, "Helvetica Neue", Arial, sans-serif',
                          fontSize: '12px',
                          letterSpacing: '0.03em',
                        }}
                      >
                        Jak to funguje
                      </div>
                      <ol className="divide-y divide-black m-0 p-0 list-none">
                        <li className="px-4 py-2.5">
                          <span className="font-bold uppercase">1. Objednáš</span> – Objednávku přijmeme a potvrdíme e-mailem.
                        </li>
                        <li className="px-4 py-2.5">
                          <span className="font-bold uppercase">2. VOODOO808 natiskne</span> – Tvůj kousek se tiskne až po objednávce.
                        </li>
                        <li className="px-4 py-2.5">
                          <span className="font-bold uppercase">3. AKA47 odešle</span> – Zabalíme a pošleme s číslem pro sledování.
                        </li>
                      </ol>
                    </div>
                  )}
                </>
              )}

              <div className="w-full md:w-[36vw]">
                <div className="border-t border-black flex flex-col gap-1">
                  {showInfoAccordion && (
                    <div className="border-b border-black">
                      <button
                        type="button"
                        onClick={() => toggleSection('details')}
                        className="w-full flex items-center justify-between"
                        style={{ height: '48px' }}
                      >
                        <span
                          className="uppercase flex items-center"
                          style={{
                            fontFamily: 'BB-CondBold, "Helvetica Neue", Helvetica, Arial, sans-serif',
                            fontSize: '14px',
                            fontWeight: 400,
                            letterSpacing: '0.03em',
                            height: '100%',
                          }}
                        >
                          INFORMACE O PRODUKTU
                        </span>
                        <ChevronDown
                          className={`accordion-arrow transition-transform ${
                            expandedSection === 'details' ? 'accordion-arrow-active' : ''
                          }`}
                          size={16}
                          strokeWidth={1}
                        />
                      </button>
                      <div
                        className={`accordion-content ${
                          expandedSection === 'details' ? 'accordion-content-active' : ''
                        }`}
                        style={{
                          fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '14px',
                          fontWeight: 400,
                          letterSpacing: '0.03em',
                          lineHeight: '1.6',
                          maxHeight: expandedSection === 'details' ? '600px' : '0',
                          overflow: 'hidden',
                          transition: 'max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                        }}
                      >
                        <div className="pb-4">
                          {rawProductInfo && <p className="mb-2 whitespace-pre-line">{rawProductInfo}</p>}
                          {hasGenuineDescription && (
                            <p className="mb-2 whitespace-pre-line">{rawDescription}</p>
                          )}
                          <p className="mb-1">Barva: {product.color}</p>
                          <p className="mb-1">Kategorie: {product.category}</p>
                          {!mtoActive && <p className="mb-1">Made in Czech Republic</p>}
                          {isAdmin && <p className="mt-4 text-xs text-gray-600">Product ID: {product.id}</p>}
                        </div>
                      </div>
                    </div>
                  )}

                  {showSizeFitAccordion && (
                    <div className="border-b border-black">
                      <button
                        type="button"
                        onClick={() => {
                          toggleSection('size-fit');
                          if (product.sizeChartType) {
                            setShowSizeChart(true);
                          }
                        }}
                        className="w-full flex items-center justify-between"
                        style={{ height: '48px' }}
                      >
                        <span
                          className="uppercase flex items-center"
                          style={{
                            fontFamily: 'BB-CondBold, "Helvetica Neue", Helvetica, Arial, sans-serif',
                            fontSize: '14px',
                            fontWeight: 400,
                            letterSpacing: '0.03em',
                            height: '100%',
                          }}
                        >
                          VELIKOST & FIT
                        </span>
                        <ChevronDown
                          className={`accordion-arrow ${
                            expandedSection === 'size-fit' ? 'accordion-arrow-active' : ''
                          }`}
                          size={16}
                          strokeWidth={1}
                        />
                      </button>
                      <div
                        className={`accordion-content ${
                          expandedSection === 'size-fit' ? 'accordion-content-active' : ''
                        }`}
                        style={{
                          fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '14px',
                          fontWeight: 400,
                          letterSpacing: '0.03em',
                          lineHeight: '1.6',
                          maxHeight: expandedSection === 'size-fit' ? '500px' : '0',
                          overflow: 'hidden',
                          transition: 'max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                        }}
                      >
                        <div className="pb-4">
                          {rawSizeFit && <p className="mb-2 whitespace-pre-line">{rawSizeFit}</p>}
                          {isCap && (
                            <p className="mb-2">Univerzální velikost (nastavitelný snapback pásek).</p>
                          )}
                          {!mtoActive && !isSingleSize && (
                            <p className="mb-4">
                              Nenašli jste svou velikost skladem? Napište nám – můžeme ji pro vás vyrobit.
                            </p>
                          )}
                          {!isSingleSize && product.sizeChartType && (
                            <button
                              type="button"
                              onClick={() => setShowSizeChart(true)}
                              className="px-4 py-2 border border-black bg-white text-black uppercase text-xs font-medium hover:bg-black hover:text-white transition-colors"
                            >
                              Zobrazit tabulku velikostí
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="border-b border-black">
                    <button
                      type="button"
                      onClick={() => toggleSection('shipping')}
                      className="w-full flex items-center justify-between"
                      style={{ height: '48px' }}
                    >
                      <span
                        className="uppercase flex items-center"
                        style={{
                          fontFamily: 'BB-CondBold, "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '14px',
                          fontWeight: 400,
                          letterSpacing: '0.03em',
                          height: '100%',
                        }}
                      >
                        Doprava a vrácení zboží
                      </span>
                      <ChevronDown
                        className={`accordion-arrow ${
                          expandedSection === 'shipping' ? 'accordion-arrow-active' : ''
                        }`}
                        size={16}
                        strokeWidth={1}
                      />
                    </button>
                    <div
                      className={`accordion-content ${
                        expandedSection === 'shipping' ? 'accordion-content-active' : ''
                      }`}
                      style={{
                        fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                        fontSize: '14px',
                        fontWeight: 400,
                        letterSpacing: '0.03em',
                        lineHeight: '1.6',
                        maxHeight: expandedSection === 'shipping' ? '500px' : '0',
                        overflow: 'hidden',
                        transition: 'max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                      }}
                    >
                      <div className="pb-4">
                        {mtoActive ? (
                          <>
                            <p className="mb-2">
                              Zboží vyrábíme na objednávku. Výroba trvá {mtoConfig.MADE_TO_ORDER_MIN_DAYS}–
                              {mtoConfig.MADE_TO_ORDER_MAX_DAYS} dní, poté odesíláme.
                            </p>
                            <p className="mb-2">
                              Doprava: Zásilkovna CZ ({ZASILKOVNA_COST} Kč), PPL ParcelShop CZ ({PPL_PARCELSHOP_COST} Kč), Zásilkovna / Z-Box SK ({ZASILKOVNA_SK_COST} Kč). Při objednávce nad {FREE_SHIPPING_THRESHOLD.toLocaleString('cs-CZ')} Kč je doprava zdarma (CZ i SK).
                            </p>
                            <p className="mb-2">
                              Zboží lze vrátit do 14 dnů od převzetí (náklady na vrácení nese kupující).
                            </p>
                            <p>
                              Podrobné informace najdete na stránce{' '}
                              <a href="/vraceni-zbozi" className="underline">
                                Vrácení zboží
                              </a>{' '}
                              nebo v{' '}
                              <a href="/faq" className="underline">
                                FAQ
                              </a>
                              .
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="mb-2">
                              Doručení po ČR (Zásilkovna / PPL ParcelShop {ZASILKOVNA_COST} Kč) i na Slovensko (Zásilkovna / Z-Box {ZASILKOVNA_SK_COST} Kč). Při objednávce nad {FREE_SHIPPING_THRESHOLD.toLocaleString('cs-CZ')} Kč je doprava zdarma.
                            </p>
                            <p className="mb-2">
                              Vrácení zboží je možné do 14 dnů od data doručení (náklady na vrácení nese kupující).
                            </p>
                            <p>
                              Podrobné informace najdete na stránce{' '}
                              <a href="/vraceni-zbozi" className="underline">
                                Vrácení zboží
                              </a>{' '}
                              nebo v{' '}
                              <a href="/faq" className="underline">
                                FAQ
                              </a>
                              .
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {showCareAccordion && (
                    <div className="border-b border-black">
                      <button
                        type="button"
                        onClick={() => toggleSection('care')}
                        className="w-full flex items-center justify-between"
                        style={{ height: '48px' }}
                      >
                        <span
                          className="uppercase flex items-center"
                          style={{
                            fontFamily: 'BB-CondBold, "Helvetica Neue", Helvetica, Arial, sans-serif',
                            fontSize: '14px',
                            fontWeight: 400,
                            letterSpacing: '0.03em',
                            height: '100%',
                          }}
                        >
                          Péče o produkt
                        </span>
                        <ChevronDown
                          className={`accordion-arrow ${
                            expandedSection === 'care' ? 'accordion-arrow-active' : ''
                          }`}
                          size={16}
                          strokeWidth={1}
                        />
                      </button>
                      <div
                        className={`accordion-content ${
                          expandedSection === 'care' ? 'accordion-content-active' : ''
                        }`}
                        style={{
                          fontFamily: 'BB-Regular, "Helvetica Neue", Helvetica, Arial, sans-serif',
                          fontSize: '14px',
                          fontWeight: 400,
                          letterSpacing: '0.03em',
                          lineHeight: '1.6',
                          maxHeight: expandedSection === 'care' ? '500px' : '0',
                          overflow: 'hidden',
                          transition: 'max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                        }}
                      >
                        <div className="pb-4">
                          {rawCareInfo ? (
                            <div className="whitespace-pre-line">{rawCareInfo}</div>
                          ) : isCap ? (
                            <>
                              <p className="mb-1">Čistit pouze lokálně vlhkým hadříkem.</p>
                              <p className="mb-1">Neprat v pračce.</p>
                              <p className="mb-1">Nebělit.</p>
                              <p className="mb-1">Nesušit v sušičce.</p>
                              <p className="mb-1">Sušit volně na vzduchu ve stínu (udržovat tvar).</p>
                              <p className="mb-1">Nežehlit.</p>
                              <p>Nečistit chemicky.</p>
                            </>
                          ) : isCD ? (
                            <p>
                              Uchovávejte v obalu mimo přímé sluneční záření a zdroje tepla. Chraňte před vlhkostí a prachem. Držte pouze za okraje a středový otvor, nedotýkejte se datové vrstvy. Čistěte jemným, suchým hadříkem z mikrovlákna směrem od středu k okraji.
                            </p>
                          ) : (
                            <>
                              <p className="mb-1">Prát max. při 30°C - šetrný proces</p>
                              <p className="mb-1">Prát naruby</p>
                              <p className="mb-1">Nebělit</p>
                              <p className="mb-1">Nesušit v sušičce</p>
                              <p className="mb-1">Sušit na vzduchu ve stínu</p>
                              <p className="mb-1">Nežehlit</p>
                              <p>Nečistit chemicky</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div style={{ height: '64px' }}></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Size Chart Modal */}
      <SizeChart
        type={product.sizeChartType}
        data={product.sizeChartData}
        isOpen={showSizeChart}
        onClose={() => setShowSizeChart(false)}
      />

      <style jsx>{`
        .heart-icon-pdp {
          transition: transform 0.1s ease;
          cursor: pointer;
        }

        .heart-icon-pdp.liked {
          animation: scalePop 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        }

        @keyframes scalePop {
          0% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.3);
          }
          100% {
            transform: scale(1);
          }
        }

        .heart-icon-pdp path {
          transition: fill 0.2s ease;
        }

        .accordion-arrow {
          transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .accordion-arrow-active {
          transform: rotate(180deg);
        }
      `}</style>
    </div>
  );
}
