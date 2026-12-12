/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'utfs.io',
      },
      {
        protocol: 'https',
        hostname: '*.ufs.sh',
      },
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: 'ilnuafwmrjyn1hfl.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: '*.replit.dev',
      },
      {
        protocol: 'https',
        hostname: '*.replit.app',
      },
      {
        protocol: 'https',
        hostname: 'ufosport.cz',
      },
      {
        protocol: 'https',
        hostname: 'www.ufosport.cz',
      },
    ],
  },
  swcMinify: false,
  poweredByHeader: false,
  devIndicators: {
    buildActivity: false,
  },
  experimental: {
    serverComponentsExternalPackages: ['@react-pdf/renderer'],
    serverActions: {
      allowedOrigins: [
        'ufosport.cz',
        'www.ufosport.cz',
        'localhost:5000',
        '0.0.0.0:5000',
        '*.replit.dev',
        '*.replit.app',
      ],
    },
  },
  onDemandEntries: {
    maxInactiveAge: 60 * 1000,
    pagesBufferLength: 5,
  },
  headers: async () => {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Access-Control-Allow-Credentials',
            value: 'true',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
        ],
      },
    ];
  },
  redirects: async () => {
    return [
      {
        source: '/kategorie/:slug',
        destination: '/:slug',
        permanent: true,
      },
      {
        source: '/produkty',
        destination: '/produkty/zobrazit-vse',
        permanent: false,
      },
    ];
  },
};

module.exports = nextConfig;
