import { getServerSession } from 'next-auth/next';
import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { authOptions } from '@/lib/auth';
import { optimizeUploadedImage } from '@/lib/image-optimize';

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif'];
const MAX_SIZE = 20 * 1024 * 1024; // 20MB

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: 'Žádný soubor nebyl nahrán' }, { status: 400 });
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: 'Neplatný typ obrázku. Přijímáme PNG, JPG, WebP, GIF, AVIF.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: 'Soubor je příliš velký. Maximum je 20 MB.' },
        { status: 400 }
      );
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const base = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9-_]/g, '_').slice(0, 50);
    const filename = `email-${base}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const buffer = await optimizeUploadedImage(rawBuffer, file.type);

    const uploadsDir = join(process.cwd(), 'public', 'uploads', 'images');
    await mkdir(uploadsDir, { recursive: true });
    await writeFile(join(uploadsDir, filename), buffer);

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://ufosport.cz';
    const url = `${siteUrl}/uploads/images/${filename}`;

    return NextResponse.json({ url }, { status: 200 });
  } catch (error) {
    console.error('Error uploading email image:', error);
    return NextResponse.json({ error: 'Nahrávání selhalo' }, { status: 500 });
  }
}
