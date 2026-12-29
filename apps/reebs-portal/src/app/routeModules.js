import { isReebsModuleActive } from "@faako/config";

// The separate Water app is reached by role, not by the REEBS module policy.
export const PLATFORM_ROUTE = "platform";

// Routes of switched-off modules redirect instead of rendering (RB-10). The API
// refuses their requests too, so this is navigation, not the security boundary.
export const isReebsRouteActive = (route) =>
  !route?.module || route.module === PLATFORM_ROUTE || isReebsModuleActive(route.module);

export const getInactiveRouteRedirect = (route) => route?.inactiveRedirect || "/admin";
