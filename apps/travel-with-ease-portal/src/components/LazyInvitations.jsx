import { lazy, Suspense } from "react";
import { AnimatedLoadingState } from "@faako/ui";

const Invitations = lazy(() => import("./Invitations.jsx"));

export default function LazyInvitations(props) {
  return (
    <Suspense fallback={<AnimatedLoadingState compact title="Loading invitations" />}>
      <Invitations {...props} />
    </Suspense>
  );
}
