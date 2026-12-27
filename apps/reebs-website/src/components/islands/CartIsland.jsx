import Cart from "../../views/Cart/Cart.jsx";
import PublicCommercePaused from "../PublicCommercePaused/PublicCommercePaused.jsx";
import { STOREFRONT_CART_ENABLED } from "../../config/storefrontCommerce.js";
import { createPublicRouteIsland } from "./createPublicRouteIsland.jsx";

// While ordering and booking are paused the cart page says so, like checkout (R7).
const CartRoute = (props) => (STOREFRONT_CART_ENABLED ? <Cart {...props} /> : <PublicCommercePaused />);

const CartIsland = createPublicRouteIsland(CartRoute, "/cart");
export default CartIsland;
