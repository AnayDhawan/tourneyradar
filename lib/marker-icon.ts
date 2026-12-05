// The blue tournament pin, shared by the interactive map and the hero's preview map. A react-leaflet <Marker> with no
// icon falls back to Leaflet's default image, whose URL the bundle does not serve, so the browser shows a broken image
// with the alt text "Marker" instead of a pin.
import type * as Leaflet from 'leaflet';

export const TOURNAMENT_MARKER_HTML = `
  <div style="
    width: 32px;
    height: 32px;
    background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
    border: 3px solid white;
    border-radius: 50%;
    box-shadow: 0 3px 10px rgba(0,0,0,0.3);
    display: flex;
    align-items: center;
    justify-content: center;
  ">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="white">
      <path d="M19 22H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2z"/>
      <circle cx="12" cy="13" r="4" fill="white" stroke="white"/>
    </svg>
  </div>
`;

/** The pin as a Leaflet DivIcon. Takes the Leaflet module so callers keep loading it lazily, in the browser only. */
export function tournamentMarkerIcon(L: typeof Leaflet): Leaflet.DivIcon {
  return L.divIcon({
    className: 'tournament-marker',
    html: TOURNAMENT_MARKER_HTML,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
    popupAnchor: [0, -32],
  });
}
