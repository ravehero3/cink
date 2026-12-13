/**
 * Normalize image paths for storefront rendering and APIs.
 * Local /uploads/* paths remain relative so they always load from the
 * active domain (ufosport.cz or www.ufosport.cz) without cross-host issues.
 */
export function getFullImageUrl(imagePath: string | null | undefined): string {
  if (!imagePath) return '';

  // Normalize old hardcoded absolute ufosport.cz upload URLs to relative paths
  // when rendering in the app so apex/www always stay same-origin.
  if (imagePath.startsWith('https://ufosport.cz/uploads/')) {
    return imagePath.slice('https://ufosport.cz'.length);
  }
  if (imagePath.startsWith('https://www.ufosport.cz/uploads/')) {
    return imagePath.slice('https://www.ufosport.cz'.length);
  }

  return imagePath;
}

/**
 * Convert a relative upload path into an absolute URL for OpenGraph / crawlers.
 */
export function toAbsoluteSiteUrl(imagePath: string | null | undefined): string {
  if (!imagePath) return '';
  if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
    return imagePath;
  }
  const baseUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.ufosport.cz';
  return imagePath.startsWith('/') ? `${baseUrl}${imagePath}` : `${baseUrl}/${imagePath}`;
}
