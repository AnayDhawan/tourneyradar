// How a row's `source` column reads on the site. The column holds a short slug; a visitor sees the name of the place
// the listing came from, and the detail page's button links back to it.

const LABELS: Record<string, string> = {
  'chess-results': 'Chess-Results',
  ecf: 'English Chess Federation',
  'organizer-submission': 'Organizer submission',
};

/** The name of a source for display, or the slug itself for one this file does not know yet. */
export function sourceLabel(source: string | null | undefined): string {
  if (!source) return '';
  return LABELS[source] ?? source;
}

/** The text of the button that opens the row's source_url: "View on Chess-Results", "View on the English Chess Federation". */
export function sourceLinkText(source: string | null | undefined): string {
  if (source === 'ecf') return 'View on the English Chess Federation';
  if (!source || source === 'chess-results') return 'View on Chess-Results';
  return `View on ${sourceLabel(source)}`;
}
