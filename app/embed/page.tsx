import type { Metadata } from "next";
import { Suspense } from "react";
import EmbedWidget from "./EmbedWidget";
import "./embed.css";

// The page other sites frame (see app/widget for the snippet). Static: the list is fetched in the browser, so the
// framing site's traffic never renders anything on the server. next.config.ts lets any site frame this path only.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Upcoming chess tournaments",
  robots: { index: false, follow: true },
};

export default function EmbedPage() {
  return (
    <Suspense fallback={null}>
      <EmbedWidget />
    </Suspense>
  );
}
