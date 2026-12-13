import { Suspense } from 'react';
import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { getFullImageUrl, toAbsoluteSiteUrl } from '@/lib/image-url';
import { isMadeToOrderProduct, getMadeToOrderConfig } from '@/lib/made-to-order';
import ProductDetailClient, { type ProductDetailData } from './ProductDetailClient';
import type { SizeChartType } from '@/components/SizeChart';

export const dynamic = 'force-dynamic';

async function getProductBySlug(slug: string): Promise<ProductDetailData | null> {
  const product = await prisma.product.findFirst({
    where: {
      slug,
      isVisible: true,
    },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      shortDescription: true,
      price: true,
      category: true,
      color: true,
      images: true,
      sizes: true,
      totalStock: true,
      productInfo: true,
      sizeFit: true,
      shippingInfo: true,
      careInfo: true,
      sizeChartType: true,
      sizeChartData: true,
      productType: true,
      productImage: true,
      isPreorder: true,
      preorderDeadline: true,
      isMadeToOrder: true,
      seoTitle: true,
      seoDescription: true,
      ogImage: true,
    },
  });

  if (!product) return null;

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    shortDescription: product.shortDescription || undefined,
    price: Number(product.price),
    category: product.category,
    color: product.color,
    images: (product.images || []).map((img) => getFullImageUrl(img)),
    sizes: (product.sizes as Record<string, number>) || {},
    totalStock: product.totalStock,
    productInfo: product.productInfo || undefined,
    sizeFit: product.sizeFit || undefined,
    shippingInfo: product.shippingInfo || undefined,
    careInfo: product.careInfo || undefined,
    sizeChartType: (product.sizeChartType as SizeChartType) || undefined,
    sizeChartData: product.sizeChartData || undefined,
    productType: product.productType || undefined,
    productImage: product.productImage ? getFullImageUrl(product.productImage) : undefined,
    isPreorder: product.isPreorder,
    preorderDeadline: product.preorderDeadline ? product.preorderDeadline.toISOString() : null,
    isMadeToOrder: product.isMadeToOrder,
  };
}

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const product = await getProductBySlug(params.slug);
  if (!product) {
    return {
      title: 'Produkt nenalezen | UFO SPORT',
    };
  }

  const mtoActive = isMadeToOrderProduct(product);
  const cfg = getMadeToOrderConfig(product.slug);
  const baseDesc = (product.description || product.name).slice(0, 140);
  const description = mtoActive
    ? `Výroba na objednávku · Odeslání do ${cfg.MADE_TO_ORDER_MAX_DAYS} dnů. ${baseDesc}`
    : baseDesc;

  return {
    title: `${product.name} | UFO SPORT`,
    description,
    openGraph: {
      title: `${product.name} | UFO SPORT`,
      description,
      images: product.images[0] ? [toAbsoluteSiteUrl(product.images[0])] : [],
    },
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: { slug: string };
}) {
  const product = await getProductBySlug(params.slug);

  const mtoActive = isMadeToOrderProduct(product);
  const cfg = getMadeToOrderConfig(product?.slug);

  // Use schema.org/InStock for made-to-order items because orders remain continuously open
  // (unlike schema.org/PreOrder which signals an unreleased future drop date).
  const jsonLd = product
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        image: product.images,
        description: mtoActive
          ? `Výroba na objednávku, odeslání do ${cfg.MADE_TO_ORDER_MAX_DAYS} dnů. ${product.description || ''}`.trim()
          : product.description,
        brand: {
          '@type': 'Brand',
          name: 'UFO SPORT',
        },
        offers: {
          '@type': 'Offer',
          url: `https://ufosport.cz/produkty/${product.slug}`,
          priceCurrency: 'CZK',
          price: product.price,
          availability: 'https://schema.org/InStock',
        },
      }
    : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
      <Suspense fallback={<div className="flex items-center justify-center h-96"><p className="text-sm">Načítání...</p></div>}>
        <ProductDetailClient initialProduct={product} />
      </Suspense>
    </>
  );
}
