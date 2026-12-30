import React from "react";
import { getPublicStockUnits } from "../../utils/publicStock.js";
import { REEBS_PUBLIC_COMMERCE } from "@faako/config";
import "./AddToCartButton.css";
import { AppIcon } from "/src/components/Icon/Icon";
import { faMinus, faPlus, faShoppingCart, faTrash, faWhatsapp } from "/src/icons/iconSet";
import { useCart } from "/src/components/CartContext/CartContext";
import {
  getCartItemKey,
  getCartItemMaxSelectableQuantity,
  isRentalCartItem,
  isRentalCartItemBookable,
} from "/src/utils/cart";
import { getCatalogItemDisplayName } from "/src/utils/itemMediaBackgrounds";

import { buildWhatsAppEnquiryUrl } from "../../config/storefrontCommerce.js";
function AddToCartButton({
  item,
  onCartChange,
  variant = "default",
  addLabel,
  unavailableLabel,
}) {
  const { cart, addToCart, updateQuantity, removeFromCart } = useCart();
  const itemKey = getCartItemKey(item);
  const inCart = cart.find((entry) => getCartItemKey(entry) === itemKey);
  const statusValue =
    typeof item.status === "string"
      ? item.status.toLowerCase()
      : item.status === false || item.isActive === false
        ? "unavailable"
        : "";
  const quantity = getPublicStockUnits(item);
  const isUnavailable = statusValue === "unavailable";
  const isRental = isRentalCartItem(item);
  const maxSelectable = getCartItemMaxSelectableQuantity(inCart || item);
  const maxedOut = inCart && (maxSelectable <= 0 || inCart.cartQuantity >= maxSelectable);
  const canAdd = isRental
    ? isRentalCartItemBookable(item) && maxSelectable > 0
    : quantity > 0 && !isUnavailable;
  const itemDisplayName = getCatalogItemDisplayName(item, "item");
  const buttonLabel = canAdd
    ? addLabel || "Add to cart"
    : unavailableLabel || (isRental ? "Check availability" : "Out of stock");

  const handleAdd = () => {
    if (canAdd) {
      addToCart(item);
      onCartChange?.("added");
    }
  };

  const handleDecrease = () => {
    if (!inCart) return;

    if (inCart.cartQuantity > 1) {
      updateQuantity(item, -1);
      onCartChange?.("decremented");
      return;
    }

    removeFromCart(item);
    onCartChange?.("removed");
  };

  const handleIncrease = () => {
    if (!inCart || maxedOut || isUnavailable) return;
    updateQuantity(item, 1);
    onCartChange?.("incremented");
  };

  if (!(isRental ? REEBS_PUBLIC_COMMERCE.bookingEnabled : REEBS_PUBLIC_COMMERCE.checkoutEnabled)) {
    // Ordering is paused: lead with an enquiry instead of a disabled cart button (R7).
    return (
      <a
        className="shop-add-to-cart shop-enquire"
        data-variant={variant}
        href={buildWhatsAppEnquiryUrl(itemDisplayName)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Ask about ${itemDisplayName} on WhatsApp`}
      >
        <AppIcon icon={faWhatsapp} />
        <span>Enquire on WhatsApp</span>
      </a>
    );
  }

  return inCart ? (
    <div
      className="shop-cart-controls"
      data-variant={variant}
      data-maxed={maxedOut || undefined}
      aria-label={`Update quantity for ${itemDisplayName}`}
    >
      <button
        type="button"
        className="shop-cart-control is-decrease"
        onClick={handleDecrease}
        aria-label={inCart.cartQuantity > 1 ? "Remove one" : "Remove item"}
      >
        <AppIcon icon={inCart.cartQuantity > 1 ? faMinus : faTrash} />
      </button>

      <span className="shop-cart-count" aria-live="polite">
        {inCart.cartQuantity}
      </span>

      <button
        type="button"
        className="shop-cart-control is-increase"
        onClick={handleIncrease}
        disabled={maxedOut || isUnavailable}
        aria-label="Add one"
      >
        <AppIcon icon={faPlus} />
      </button>
    </div>
  ) : (
    <button
      type="button"
      className="shop-add-to-cart"
      data-variant={variant}
      onClick={handleAdd}
      disabled={!canAdd}
      aria-live="polite"
      aria-label={buttonLabel}
    >
      <AppIcon icon={faShoppingCart} />
      <span>{buttonLabel}</span>
    </button>
  );
}

export default AddToCartButton;
