"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import BaseLayout from "@/components/BaseLayout";
import FeedbackForm from "@/components/FeedbackForm";
import { parseTournamentId } from "@/lib/feedback";

// /feedback?type=data&tournament=<id> is the "Report wrong info" form for one
// tournament (#270); without those parameters it is the star-rating form.
function FeedbackPageInner() {
  const searchParams = useSearchParams();
  const tournamentId = parseTournamentId(searchParams.get("tournament"));
  const isReport = searchParams.get("type") === "data" && tournamentId !== null;
  const from = searchParams.get("from");
  // Only same-site paths are kept, since the value is shown back as a link.
  const fromPage = from && from.startsWith("/") && !from.startsWith("//") ? from : isReport ? `/tournaments/${tournamentId}` : "/";

  return (
    <div className="feedback-card">
      {isReport ? (
        <FeedbackForm fromPage={fromPage} kind="data_problem" tournamentId={tournamentId} />
      ) : (
        <FeedbackForm fromPage={fromPage} />
      )}
    </div>
  );
}

export default function FeedbackPage() {
  return (
    <BaseLayout>
      <section className="feedback-section">
        <Suspense fallback={null}>
          <FeedbackPageInner />
        </Suspense>
      </section>
    </BaseLayout>
  );
}
