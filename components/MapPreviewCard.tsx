"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DivIcon } from "leaflet";
import { tournamentMarkerIcon } from "@/lib/marker-icon";

const MapContainer = dynamic(
  () => import("react-leaflet").then((m) => m.MapContainer),
  { ssr: false },
);
const TileLayer = dynamic(() => import("react-leaflet").then((m) => m.TileLayer), { ssr: false });
const Marker = dynamic(() => import("react-leaflet").then((m) => m.Marker), { ssr: false });
const MarkerClusterGroup = dynamic(
  () =>
    import("react-leaflet-cluster").then(
      (m) => m.default as unknown as React.ComponentType<{ chunkedLoading?: boolean; children?: React.ReactNode }>,
    ),
  { ssr: false },
);

interface PreviewTournament {
  id: string;
  lat?: number;
  lng?: number;
}

interface MapPreviewCardProps {
  tournaments: PreviewTournament[];
}

// Used only when there is nothing to fit the view to.
const WORLD_BOUNDS: [[number, number], [number, number]] = [[-55, -170], [70, 180]];

/**
 * Non-interactive snapshot of the live tournament map for the hero. The
 * whole card is a link that scrolls down to the real, interactive
 * Tournament Explorer (#tournaments) on the same page.
 */
export default function MapPreviewCard({ tournaments }: MapPreviewCardProps) {
  // The same pin as the interactive map. Without an icon a lone (unclustered) marker shows Leaflet's default image,
  // which the bundle does not serve: a broken image labelled "Marker".
  const [icon, setIcon] = useState<DivIcon | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (!cancelled) setIcon(tournamentMarkerIcon(L));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Every mapped tournament, so the cluster counts add up to the "on the map" figure above the card.
  // Clustering keeps the DOM small whatever the number of pins.
  const points = tournaments.filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng));

  // Fit the view to the pins, so none is cut off at any card size.
  const bounds: [[number, number], [number, number]] = points.length
    ? points.reduce<[[number, number], [number, number]]>(
        ([[south, west], [north, east]], t) => [
          [Math.min(south, t.lat!), Math.min(west, t.lng!)],
          [Math.max(north, t.lat!), Math.max(east, t.lng!)],
        ],
        [[90, 180], [-90, -180]],
      )
    : WORLD_BOUNDS;

  return (
    <div className="map-preview-card">
      <MapContainer
        bounds={bounds}
        boundsOptions={{ padding: [28, 28], maxZoom: 5 }}
        zoomSnap={0.1}
        dragging={false}
        scrollWheelZoom={false}
        zoomControl={false}
        touchZoom={false}
        doubleClickZoom={false}
        boxZoom={false}
        keyboard={false}
        attributionControl={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {icon && (
        <MarkerClusterGroup chunkedLoading>
          {points.map((t) => (
            // Decorative: the card itself is the link, so the pins are not focusable buttons.
            <Marker key={t.id} position={[t.lat!, t.lng!]} icon={icon} interactive={false} keyboard={false} />
          ))}
        </MarkerClusterGroup>
        )}
      </MapContainer>

      <div className="map-preview-badge">Live data, OpenStreetMap</div>

      <Link href="#tournaments" className="map-preview-overlay">
        <span className="map-preview-pill">
          View live map
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M7 17L17 7M17 7H8M17 7V16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </Link>
    </div>
  );
}
