import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const products = await prisma.product.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(products);
  } catch (error) {
    console.error('Error fetching products:', error);
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const data = await request.json();
    
    const slug = data.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const totalStock = Object.values(data.sizes || {}).reduce(
      (sum: number, stock: any) => sum + (Number(stock) || 0),
      0
    );

    const product = await prisma.product.create({
      data: {
        name: data.name,
        slug,
        description: data.description,
        shortDescription: data.shortDescription || null,
        price: data.price,
        category: data.category,
        color: data.color,
        images: data.images || [],
        videoUrl: data.videoUrl || null,
        sizes: data.sizes || {},
        totalStock,
        isVisible: data.isVisible ?? true,
        productInfo: data.productInfo || null,
        sizeFit: data.sizeFit || null,
        shippingInfo: data.shippingInfo || null,
        careInfo: data.careInfo || null,
        sizeChartType: data.sizeChartType || null,
        sizeChartData: data.sizeChartData || null,
        productType: data.productType || null,
        isPreorder: data.isMadeToOrder ? false : (data.isPreorder ?? false),
        preorderDeadline: data.isMadeToOrder ? null : (data.preorderDeadline ? new Date(data.preorderDeadline) : null),
        isMadeToOrder: data.isMadeToOrder ?? false,
      },
    });

    return NextResponse.json(product);
  } catch (error) {
    console.error('Error creating product:', error);
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 });
  }
}
