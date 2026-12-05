import { generateStaticPageMetadata } from "@/app/lib/metadata";

// page.tsx is a client component, which cannot export metadata, so it lives here.
export const metadata = generateStaticPageMetadata(
  "/widget",
  "Tournament widget",
  "Put a live list of upcoming chess tournaments on your club or federation site: one iframe, filtered by country, time control and FIDE rating.",
);

export default function WidgetLayout({ children }: { children: React.ReactNode }) {
  return children;
}
