"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/Toast";
import { trackEvent } from "@/lib/track";
import { buildFeedbackRow, reportIssueUrl, type FeedbackKind } from "@/lib/feedback";

const MAX_RATING = 5;
const REPO_URL = "https://github.com/AnayDhawan/tourneyradar";

type Props = {
  fromPage: string;
  title?: string;
  subtitle?: string;
  /** Called right after a successful submit, e.g. so a modal can close itself. */
  onSubmitted?: () => void;
  /** "data_problem" turns the form into a "wrong info" report about one tournament (#270). */
  kind?: FeedbackKind;
  /** The tournament a data report is about. */
  tournamentId?: string;
};

// Shared star-rating + optional-comment + submit UI, used by both the
// dedicated /feedback page (linked from About) and the full-screen popup
// (FeedbackPrompt) so the actual insert-into-Supabase logic lives in one
// place rather than two.
export default function FeedbackForm({ fromPage, title, subtitle, onSubmitted, kind = "rating", tournamentId }: Props) {
  const isReport = kind === "data_problem";
  const { user, userType } = useAuth();
  const { showToast } = useToast();

  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  // A report that could not be saved (for example before its migration is applied)
  // is offered as a prefilled GitHub issue instead of being lost.
  const [failed, setFailed] = useState(false);

  const displayed = hover || rating;

  const canSubmit = isReport ? comment.trim().length > 0 : rating >= 1;

  const handleSubmit = useCallback(async () => {
    if (!canSubmit || submitting) return;
    const playerId = userType === "player" ? (user?.id ?? null) : null;
    const built = buildFeedbackRow({ kind, playerId, rating, comment, pageUrl: fromPage, tournamentId });
    if ("error" in built) {
      showToast(built.error, "error");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.from("feedback").insert(built.row);
      if (error) throw error;
      trackEvent(isReport ? "data_report_submitted" : "feedback_submitted", isReport ? { page: fromPage } : { rating, page: fromPage });
      try {
        localStorage.setItem("tr_feedback_ok", "1");
      } catch {
        /* ignore */
      }
      setDone(true);
      onSubmitted?.();
    } catch (err) {
      console.error("Feedback submit failed:", err);
      if (isReport) setFailed(true);
      else showToast("Couldn't send feedback. Please try again.", "error");
    } finally {
      setSubmitting(false);
    }
  }, [canSubmit, submitting, kind, rating, comment, fromPage, tournamentId, isReport, user, userType, showToast, onSubmitted]);

  if (isReport && done) {
    return (
      <div className="feedback-card-thanks">
        <h1 className="font-display feedback-title">Thanks, report sent</h1>
        <p className="feedback-subtitle">A maintainer checks it against the organizer&apos;s page and fixes the listing.</p>
        <Link href={fromPage} style={{ marginTop: "1.25rem", fontSize: "0.875rem", color: "var(--text-secondary)" }}>
          Back to the tournament
        </Link>
      </div>
    );
  }

  if (isReport && failed && tournamentId) {
    return (
      <div className="feedback-card-thanks">
        <h1 className="font-display feedback-title">Couldn&apos;t save the report</h1>
        <p className="feedback-subtitle">
          You can file it on GitHub instead. Your text is already filled in.
        </p>
        <a
          href={reportIssueUrl(tournamentId, comment, fromPage)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary"
          style={{ textDecoration: "none", marginTop: "1.5rem" }}
        >
          Open a GitHub issue
        </a>
      </div>
    );
  }

  if (done) {
    return (
      <div className="feedback-card-thanks">
        <h1 className="font-display feedback-title">Thank you!</h1>
        <p className="feedback-subtitle">Your feedback helps shape what gets built next.</p>
        <p className="feedback-subtitle" style={{ marginTop: "0.5rem" }}>
          One more thing, if TourneyRadar has been useful, a GitHub star takes two
          seconds and helps a lot more than you&apos;d think.
        </p>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-signup"
          style={{ textDecoration: "none", marginTop: "1.5rem" }}
          onClick={() => trackEvent("star_link", { src: "feedback_thanks" })}
        >
          Star on GitHub
        </a>
        <Link
          href="/"
          style={{ marginTop: "1.25rem", fontSize: "0.875rem", color: "var(--text-secondary)" }}
        >
          Back to home
        </Link>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display feedback-title">
        {title ?? (isReport ? "Report wrong info" : "How's TourneyRadar working for you?")}
      </h1>
      <p className="feedback-subtitle">
        {subtitle ??
          (isReport
            ? "What is wrong with this tournament's details? A date, venue, format or link. A maintainer checks every report."
            : "Rate your experience and tell us what to fix or build next. Takes 30 seconds.")}
      </p>

      {!isReport && (
      <div role="group" aria-label="Rating" className="feedback-stars">
        {Array.from({ length: MAX_RATING }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`Rate ${n} ${n === 1 ? "star" : "stars"}`}
            aria-pressed={rating === n}
            onClick={() => setRating(n)}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            className="feedback-star-btn"
            style={{ color: n <= displayed ? "#f59e0b" : "var(--text-muted)" }}
          >
            {n <= displayed ? "★" : "☆"}
          </button>
        ))}
      </div>
      )}

      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder={isReport ? "For example: the start date is 14 March, not 12 March." : "Anything we should know? (optional)"}
        rows={4}
        maxLength={4000}
        aria-label={isReport ? "What is wrong" : "Feedback comment"}
        className="feedback-textarea"
      />

      <button
        type="button"
        className="btn btn-primary feedback-submit-btn"
        onClick={handleSubmit}
        disabled={!canSubmit || submitting}
      >
        {submitting ? "Sending…" : isReport ? "Send report" : "Submit feedback"}
      </button>
    </div>
  );
}
