import { describe, expect, it } from 'vitest';
import { sourceLabel, sourceLinkText } from './sources';

describe('sourceLabel', () => {
  it('names the known sources', () => {
    expect(sourceLabel('chess-results')).toBe('Chess-Results');
    expect(sourceLabel('ecf')).toBe('English Chess Federation');
    expect(sourceLabel('organizer-submission')).toBe('Organizer submission');
  });

  it('falls back to the slug, and to nothing for an empty value', () => {
    expect(sourceLabel('newsource')).toBe('newsource');
    expect(sourceLabel(null)).toBe('');
  });
});

describe('sourceLinkText', () => {
  it('links back to where the listing came from', () => {
    expect(sourceLinkText('chess-results')).toBe('View on Chess-Results');
    expect(sourceLinkText('ecf')).toBe('View on the English Chess Federation');
    expect(sourceLinkText(undefined)).toBe('View on Chess-Results');
  });
});
