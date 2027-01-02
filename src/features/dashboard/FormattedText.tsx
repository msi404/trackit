import { CatchBoundary } from "@tanstack/react-router";
import { lazy, type ReactElement, type ReactNode, Suspense } from "react";
import type { TicketDetails } from "@/types/workspace";

const JiraDocument = lazy(() => import("./JiraDocument"));

export const FormattedText = ({
  document,
  fallback,
  renderImage,
}: {
  document: TicketDetails["document"];
  fallback: ReactElement;
  renderImage?: (id: string) => ReactNode;
}) => {
  if (!document?.content.length) return fallback;
  return (
    <CatchBoundary getResetKey={() => document} errorComponent={() => fallback}>
      <Suspense fallback={fallback}>
        <JiraDocument value={document} renderImage={renderImage} />
      </Suspense>
    </CatchBoundary>
  );
};
