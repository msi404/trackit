import Skeleton from "@atlaskit/skeleton";

export const LoadingSection = ({ label }: { label: string }) => (
  <div role="status" aria-label={label} className="grid gap-3 py-5">
    <Skeleton width="32%" height={18} isShimmering />
    <Skeleton width="96%" height={14} isShimmering />
    <Skeleton width="80%" height={14} isShimmering />
    <Skeleton width="60%" height={14} isShimmering />
  </div>
);
