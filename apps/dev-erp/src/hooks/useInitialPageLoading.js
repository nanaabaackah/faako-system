import { useEffect, useState } from "react";

// Preserve the page during subsequent refreshes after its initial request settles.
export function useInitialPageLoading(loading) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!loading) setSettled(true);
  }, [loading]);
  return loading && !settled;
}
