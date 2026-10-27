import { handleOptions, jsonResponse } from './_utils';

export const config = {
  runtime: 'edge',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return handleOptions();
  }

  // Extract Vercel Edge Geolocation Headers
  const country = req.headers.get('x-vercel-ip-country') || 'PK';
  const countryRegion = req.headers.get('x-vercel-ip-country-region') || 'PB';
  const city = decodeURIComponent(req.headers.get('x-vercel-ip-city') || 'Lahore');
  const latitude = req.headers.get('x-vercel-ip-latitude') || '31.5204';
  const longitude = req.headers.get('x-vercel-ip-longitude') || '74.3587';
  const timezone = req.headers.get('x-vercel-ip-timezone') || 'Asia/Karachi';

  // Geo-targeted localized messaging & market targeting
  const isDomestic = country === 'PK';
  const currency = country === 'PK' ? 'PKR' : country === 'AE' ? 'AED' : country === 'GB' ? 'GBP' : 'USD';
  const recommendedTier = isDomestic ? 'Enterprise Architecture & Local SEO' : 'International Flagship & Cross-Border Lead Gen';

  return jsonResponse(
    {
      success: true,
      geo: {
        country,
        countryRegion,
        city,
        latitude,
        longitude,
        timezone,
      },
      context: {
        market: isDomestic ? 'Domestic Flagship' : 'Global Export',
        currency,
        recommendedTier,
        primaryContactMethod: isDomestic ? 'WhatsApp Direct' : 'Email & Scheduled Call',
        servingNeighborhoods: isDomestic
          ? ['DHA Lahore', 'Gulberg', 'Model Town', 'Bahria Town', 'Cantt', 'Johar Town']
          : ['London', 'Dubai', 'New York', 'Riyadh'],
      },
      cachedAt: new Date().toISOString(),
    },
    200,
    {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    }
  );
}
