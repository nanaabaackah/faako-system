import {
  MemoryRouter,
  Route,
  Routes,
} from "react-router-dom";
import { patchOrganizationFetch, TemplateConfigProvider } from "@faako/core";
import AuthProvider from "../AuthContext/AuthContext.jsx";
import { CartProvider } from "../CartContext/CartContext.jsx";
import CartOverlay from "../CartOverlay/CartOverlay.jsx";
import { STOREFRONT_CART_ENABLED } from "../../config/storefrontCommerce.js";

// Route islands hydrate on load, before ClientSetupIsland (client:idle). Patch fetch
// here too, so their first relative /api calls go to the API host instead of the
// static site. The patch runs once and does nothing on the server.
patchOrganizationFetch();

export const createCatalogueRouteIsland = (PageComponent, routePattern) => {
  function CatalogueRouteIsland({ path = routePattern, ...pageProps }) {
    const routePath = String(path || routePattern);

    return (
      <MemoryRouter initialEntries={[routePath]}>
        <CartProvider>
          <TemplateConfigProvider>
            <AuthProvider>
              <div className="main astro-route-island">
                <Routes>
                  <Route
                    path={routePattern}
                    element={<PageComponent {...pageProps} />}
                  />
                </Routes>
                {STOREFRONT_CART_ENABLED ? <CartOverlay /> : null}
              </div>
            </AuthProvider>
          </TemplateConfigProvider>
        </CartProvider>
      </MemoryRouter>
    );
  }

  CatalogueRouteIsland.displayName =
    `${PageComponent.displayName || PageComponent.name || "Catalogue"}Island`;
  return CatalogueRouteIsland;
};
