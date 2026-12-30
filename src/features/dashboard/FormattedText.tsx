import { CatchBoundary } from "@tanstack/react-router";
import { lazy, type ReactElement, Suspense } from "react";
import type { TicketDetails } from "@/types/workspace";

const JiraDocument = lazy(() => import("./JiraDocument"));

export const FormattedText = ({
  document,
  fallback,
}: {
  document: TicketDetails["document"];
  fallback: ReactElement;
}) => {
  if (!document?.content.length) return fallback;
  return (
    <CatchBoundary getResetKey={() => document} errorComponent={() => fallback}>
      <Suspense fallback={fallback}>
        <JiraDocument value={document} />
      </Suspense>
    </CatchBoundary>
  );
};
