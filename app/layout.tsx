import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/AuthContext";
import { ToastProvider } from "@/components/Toast";
import { GoogleAnalytics } from '@next/third-parties/google';
import { QueryProvider } from "./providers";
import { Analytics } from '@vercel/analytics/react';
import { inter, poppins } from "./fonts";
import FeedbackPrompt from "@/components/FeedbackPrompt";
import UpdatesPopup from "@/components/UpdatesPopup";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import DemoCursor from "@/components/DemoCursor";
import { getChangelog } from "@/lib/changelog";

export const metadata: Metadata = {
  metadataBase: new URL('https://www.tourneyradar.com'),
  title: {
    default: "TourneyRadar | Find Chess Tournaments Worldwide",
    template: "%s | TourneyRadar"
  },
  description: "Discover over-the-board chess tournaments worldwide. Platform with 1,000+ FIDE-rated tournaments from 90+ countries. Interactive map, filters by format, country, and date.",
  keywords: [
    "chess tournaments",
    "FIDE tournaments",
    "OTB chess",
    "over the board chess",
    "chess events",
    "chess competitions",
    "chess tournament finder",
    "chess tournament map",
    "classical chess tournaments",
    "rapid chess tournaments",
    "blitz chess tournaments",
    "chess-results",
    "find chess tournaments near me",
    "international chess tournaments",
    "chess tournament calendar",
    "FIDE rated tournaments",
    "chess tournament registration"
  ],
  authors: [{ name: "TourneyRadar", url: "https://www.tourneyradar.com" }],
  creator: "TourneyRadar",
  publisher: "TourneyRadar",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://www.tourneyradar.com",
    siteName: "TourneyRadar",
    title: "TourneyRadar | Find Chess Tournaments Worldwide",
    description: "Discover 1,000+ chess tournaments from 90+ countries on an interactive map. No signup required.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "TourneyRadar - Find Chess Tournaments Worldwide"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    title: "TourneyRadar | Find Chess Tournaments Worldwide",
    description: "Discover 1,000+ chess tournaments from 90+ countries.",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
  },
  manifest: '/site.webmanifest',
  alternates: {
    canonical: 'https://www.tourneyradar.com',
  },
};

const SUPABASE_ORIGIN = (() => {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null;
  } catch {
    return null;
  }
})();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const latestRelease = getChangelog()[0] ?? null;

  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${inter.variable} ${poppins.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Sets data-theme before first paint so the hero/nav never flash the wrong theme, then briefly disables transitions so that correction itself doesn't animate. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement;d.classList.add('no-transition');var s=localStorage.getItem('theme');var r=(s==='light'||s==='dark')?s:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');d.setAttribute('data-theme',r);requestAnimationFrame(function(){requestAnimationFrame(function(){d.classList.remove('no-transition')})})}catch(e){}})()`,
          }}
        />
        {/* FAVICON - Must be first for Google to pick up */}
        {/* No SVG icon: favicon.svg is 117 KB (an embedded raster), and browsers that support
            SVG icons picked it over the 6 KB PNG on every first visit (#286). */}
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon-96x96.png" type="image/png" sizes="96x96" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/site.webmanifest" />

        {/* Every page talks to Supabase from the browser (auth, saves); open the connection
            while the HTML is still parsing (#286). */}
        {SUPABASE_ORIGIN && <link rel="preconnect" href={SUPABASE_ORIGIN} crossOrigin="anonymous" />}

        {/* Theme */}
        <meta name="theme-color" content="#3b82f6" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />

        {/* Umami Analytics */}
        {process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID && (
          <script
            defer
            src="/relay/script.js"
            data-host-url="/relay"
            data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
          />
        )}
      </head>
      <body>
        <QueryProvider>
          <AuthProvider>
            <ToastProvider>
              {/* Root layout, not per-page, so it survives client-side navigation
                  during a ?demoCursor=1 recording (see DemoCursor.tsx). */}
              <DemoCursor />
              {children}
              {/* Needs to live inside the providers: useAuth resolves player_id,
                  useToast reports submit results. */}
              <FeedbackPrompt />
              <UpdatesPopup latestRelease={latestRelease} />
              <ServiceWorkerRegister />
            </ToastProvider>
          </AuthProvider>
        </QueryProvider>
        {process.env.NEXT_PUBLIC_GA_ID && (
          <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_ID} />
        )}
        <Analytics />
      </body>
    </html>
  );
}
