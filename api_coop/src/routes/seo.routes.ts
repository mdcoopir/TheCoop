import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { properties, propertyPhotos } from "../db/schema.js";
import { US_VACATION_EXPERIENCES } from "../services/vacation-experiences.js";

const router = Router();

const propertyIdParamSchema = z.object({
  id: z.string().uuid(),
});

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

// ===========================================================================
// 1. DYNAMIC XML SITEMAP (GET /api/seo/sitemap.xml)
// ===========================================================================
router.get("/sitemap.xml", async (_req: Request, res: Response, next) => {
  try {
    const webBase = env.PUBLIC_WEB_URL.replace(/\/+$/, "");

    const activeListings = await db
      .select({
        id: properties.id,
        city: properties.city,
        stateProvince: properties.stateProvince,
        updatedAt: properties.updatedAt,
      })
      .from(properties)
      .where(eq(properties.status, "ACTIVE"))
      .orderBy(desc(properties.updatedAt))
      .limit(5000);

    const urls: Array<{
      loc: string;
      lastmod?: string | undefined;
      changefreq: string;
      priority: string;
    }> = [
      { loc: `${webBase}/`, changefreq: "daily", priority: "1.0" },
      { loc: `${webBase}/search`, changefreq: "daily", priority: "0.9" },
    ];

    for (const exp of US_VACATION_EXPERIENCES) {
      urls.push({
        loc: `${webBase}/search?experience=${encodeURIComponent(exp.slug)}`,
        changefreq: "weekly",
        priority: "0.7",
      });
    }

    const seenCities = new Set<string>();
    for (const prop of activeListings) {
      const cityKey = `${prop.city.trim().toLowerCase()}|${prop.stateProvince.trim().toLowerCase()}`;
      if (prop.city.trim() && !seenCities.has(cityKey)) {
        seenCities.add(cityKey);
        const dest = `${prop.city.trim()}, ${prop.stateProvince.trim()}`;
        urls.push({
          loc: `${webBase}/search?city=${encodeURIComponent(dest)}`,
          changefreq: "daily",
          priority: "0.8",
        });
      }

      urls.push({
        loc: `${webBase}/properties/${prop.id}`,
        ...(prop.updatedAt ? { lastmod: prop.updatedAt.toISOString().slice(0, 10) } : {}),
        changefreq: "daily",
        priority: "0.8",
      });
    }

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map((u) =>
        [
          "  <url>",
          `    <loc>${escapeXml(u.loc)}</loc>`,
          u.lastmod ? `    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : null,
          `    <changefreq>${u.changefreq}</changefreq>`,
          `    <priority>${u.priority}</priority>`,
          "  </url>",
        ]
          .filter(Boolean)
          .join("\n")
      ),
      "</urlset>",
    ].join("\n");

    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=900");
    return res.status(200).send(xml);
  } catch (err) {
    next(err);
  }
});

// ===========================================================================
// 2. SERVER-RENDERED CRAWLER & SOCIAL LINK PREVIEW PAGE (GET /api/seo/property/:id)
// ===========================================================================
router.get("/property/:id", async (req: Request, res: Response, next) => {
  try {
    const parsed = propertyIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      return res.status(404).type("text/html").send("<!doctype html><title>Not Found</title>");
    }

    const { id } = parsed.data;
    const [property] = await db
      .select({
        id: properties.id,
        title: properties.title,
        description: properties.description,
        propertyType: properties.propertyType,
        city: properties.city,
        stateProvince: properties.stateProvince,
        postalCode: properties.postalCode,
        countryCode: properties.countryCode,
        lat: sql<number>`ST_Y(${properties.location}::geometry)`,
        lng: sql<number>`ST_X(${properties.location}::geometry)`,
        maxGuests: properties.maxGuests,
        bedrooms: properties.bedrooms,
        bathrooms: properties.bathrooms,
        baseNightlyRateCents: properties.baseNightlyRateCents,
      })
      .from(properties)
      .where(and(eq(properties.id, id), eq(properties.status, "ACTIVE")))
      .limit(1);

    if (!property) {
      return res.status(404).type("text/html").send("<!doctype html><title>Property Not Found</title>");
    }

    const photos = await db
      .select({ storageUrl: propertyPhotos.storageUrl })
      .from(propertyPhotos)
      .where(eq(propertyPhotos.propertyId, property.id))
      .orderBy(desc(propertyPhotos.isCover), asc(propertyPhotos.displayOrder))
      .limit(5);

    const webBase = env.PUBLIC_WEB_URL.replace(/\/+$/, "");
    const canonicalUrl = `${webBase}/properties/${property.id}`;
    const pageTitle = `${property.title} — ${property.city}, ${property.stateProvince} | Vacation Marketplace`;
    const plainDesc = stripHtml(property.description).slice(0, 160);
    const metaDesc =
      plainDesc ||
      `Book ${property.title} in ${property.city}, ${property.stateProvince} directly with lower fees on Vacation Marketplace.`;
    const primaryImage = photos[0]?.storageUrl ?? "";
    const nightlyDollars = Math.round(property.baseNightlyRateCents / 100);

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "VacationRental",
      name: property.title,
      description: metaDesc,
      url: canonicalUrl,
      ...(photos.length > 0 ? { image: photos.map((p) => p.storageUrl) } : {}),
      address: {
        "@type": "PostalAddress",
        addressLocality: property.city,
        addressRegion: property.stateProvince,
        postalCode: property.postalCode,
        addressCountry: property.countryCode,
      },
      geo: {
        "@type": "GeoCoordinates",
        latitude: property.lat,
        longitude: property.lng,
      },
      containsPlace: {
        "@type": "Accommodation",
        numberOfRooms: property.bedrooms,
        numberOfBathroomsTotal: Number(property.bathrooms) || 1,
        occupancy: {
          "@type": "QuantitativeValue",
          maxValue: property.maxGuests,
        },
      },
      offers: {
        "@type": "Offer",
        priceCurrency: "USD",
        price: nightlyDollars,
        availability: "https://schema.org/InStock",
        url: canonicalUrl,
      },
    };

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:site_name" content="Vacation Marketplace" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(pageTitle)}" />
  <meta property="og:description" content="${escapeHtml(metaDesc)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  ${primaryImage ? `<meta property="og:image" content="${escapeHtml(primaryImage)}" />` : ""}
  <meta name="twitter:card" content="${primaryImage ? "summary_large_image" : "summary"}" />
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}" />
  ${primaryImage ? `<meta name="twitter:image" content="${escapeHtml(primaryImage)}" />` : ""}
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
</head>
<body>
  <main>
    <h1>${escapeHtml(property.title)}</h1>
    <p>${escapeHtml(property.city)}, ${escapeHtml(property.stateProvince)} · From $${nightlyDollars}/night · 0% Host Commission</p>
    <p>${escapeHtml(metaDesc)}</p>
    <p><a href="${escapeHtml(canonicalUrl)}">View live availability and book on Vacation Marketplace</a></p>
  </main>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(200).send(html);
  } catch (err) {
    next(err);
  }
});

export default router;
