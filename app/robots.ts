import { MetadataRoute } from 'next';

// SEO-tool and bulk scrapers. They crawl every tournament page and send no visitors, so
// each hit is a cache miss we pay for. Search engines and AI search bots are not listed:
// being found and cited is the point of the site. robots.txt is advisory, so the Vercel
// Firewall carries a matching deny rule for the ones that ignore it.
export const BLOCKED_CRAWLERS = [
  'AhrefsBot',
  'SemrushBot',
  'MJ12bot',
  'DotBot',
  'Bytespider',
  'PetalBot',
  'DataForSeoBot',
  'BLEXBot',
  'serpstatbot',
];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://www.tourneyradar.com';

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // The ?q= and ?rating= views of /tournaments are endless URL variations of the
        // same list, so crawlers get nothing from them.
        disallow: ['/api/', '/player/', '/*?q=', '/*&q=', '/*?rating=', '/*&rating='],
      },
      {
        userAgent: BLOCKED_CRAWLERS,
        disallow: '/',
      },
      {
        userAgent: 'GPTBot',
        disallow: '/api/',
      },
      {
        userAgent: 'ChatGPT-User',
        disallow: '/api/',
      },
      {
        userAgent: 'CCBot',
        disallow: '/',
      },
      {
        userAgent: 'anthropic-ai',
        disallow: '/api/',
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
