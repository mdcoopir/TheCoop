
import { HydrationScript, type JSX } from '@solidjs/web';

// The document shell (the index.html replacement), picked up by the
// src/Document.* convention; it must render the full <html> and ships no
// client JS. <HydrationScript /> is stripped from the prerendered shell in
// client mode and activates under `ssr: true`. Delete this file to fall
// back to the plugin's built-in shell.
export default function Document(props: { children: JSX.Element }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <title>Vacation Marketplace | Lower-Fee Short-Term Rentals &amp; Direct Host Stays</title>
        <meta
          name="description"
          content="Book verified short-term vacation rentals with 0% host commission and lower guest fees than Airbnb and Vrbo. Works seamlessly with OwnerRez and PriceLabs."
        />
        <meta property="og:site_name" content="Vacation Marketplace" />
        <meta property="og:type" content="website" />
        <meta
          property="og:title"
          content="Vacation Marketplace — Better Vacations. Lower Fees."
        />
        <meta
          property="og:description"
          content="0% host commission and lower guest service fees than major OTAs. Works seamlessly with OwnerRez and PriceLabs."
        />
        <meta name="twitter:card" content="summary_large_image" />
        <script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3815935123795852"
          crossorigin="anonymous"
        />
        <script src="/runtime-config.js"></script>
        <HydrationScript />
      </head>
      <body class="text-center font-sans">{props.children}</body>
    </html>
  );
}
