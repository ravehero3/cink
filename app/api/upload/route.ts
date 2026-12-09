import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { authOptions } from '@/lib/auth';
import { optimizeUploadedImage } from '@/lib/image-optimize';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 20 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Přístup zamítnut' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'Žádný soubor nebyl odeslán' }, { status: 400 });
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: `Nepodporovaný formát "${file.type}". Použijte JPG, PNG nebo WebP.` },
        { status: 400 }
      );
    }

    if (file.size > MAX_SIZE_BYTES) {
      const mb = (file.size / 1024 / 1024).toFixed(1);
      return NextResponse.json(
        { error: `Soubor je příliš velký (${mb} MB). Maximum je 20 MB.` },
        { status: 400 }
      );
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const base = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9-_]/g, '_').slice(0, 50);
    const filename = `${base}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const buffer = await optimizeUploadedImage(rawBuffer, file.type);

    const uploadsDir = join(process.cwd(), 'public', 'uploads', 'images');
    await mkdir(uploadsDir, { recursive: true });
    await writeFile(join(uploadsDir, filename), buffer);

    return NextResponse.json({
      url: `/uploads/images/${filename}`,
      publicId: filename,
    });
  } catch (error: any) {
    const msg = error?.message || 'Neznámá chyba serveru';
    console.error('Upload error:', error);
    return NextResponse.json({ error: `Upload selhal: ${msg}` }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    storage: 'local-vps',
    uploadsPath: '/uploads/images',
  });
}
