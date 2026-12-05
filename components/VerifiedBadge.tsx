import { isVerifiedTournament, VERIFIED_TITLE } from "@/lib/verified";

/** The "Verified" pill, shown only for a moderator-approved organizer submission. Renders nothing otherwise. */
export default function VerifiedBadge({ tournament }: { tournament: { source?: string | null; status?: string | null } }) {
  if (!isVerifiedTournament(tournament)) return null;
  return (
    <span className="badge badge-verified" title={VERIFIED_TITLE} aria-label={`Verified: ${VERIFIED_TITLE}`}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-1px" }}>
        <polyline points="20 6 9 17 4 12" />
      </svg>
      Verified
    </span>
  );
}
