import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/admin',
          '/admin/',
          '/api/',
          '/pokladna',
          '/platba',
          '/potvrzeni/',
          '/prihlaseni',
          '/registrace',
          '/obnovit-heslo',
          '/ucet',
          '/ulozeno',
          '/sledovani-objednavky',
        ],
      },
    ],
  };
}
