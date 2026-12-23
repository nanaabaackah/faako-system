import SearchField from "../../../components/SearchField.jsx";

export default function WaterCustomerPicker({
  value,
  onChange,
  onClear,
  onFocus,
  onBlur,
  onKeyDown,
  placeholder,
  ariaLabel,
  menuOpen,
  options,
  selectedCustomerId,
  onSelectCustomer,
  typedCustomerName,
  matchedTypedCustomer,
  onCreateCustomer,
  creatingCustomer = false,
  createError = "",
  directoryError = "",
  showDirectoryError = false,
  required = false,
  locked = false,
}) {
  return (
    <div className="water-module-customer-picker water-order-customer-picker">
      <SearchField
        value={value}
        onChange={onChange}
        onClear={onClear}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        inputClassName="water-order-customer-search"
        required={required}
        disabled={creatingCustomer || locked}
      />
      {menuOpen && !locked ? (
        options.length || typedCustomerName ? (
          <div className="water-module-customer-options" role="listbox" aria-label="Customer directory">
            {options.map((customer) => {
              const isActive = String(customer.id) === String(selectedCustomerId);
              return (
                <button
                  key={customer.id}
                  type="button"
                  disabled={creatingCustomer}
                  className={`water-module-customer-option ${isActive ? "is-active" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelectCustomer(String(customer.id))}
                >
                  <span>{customer.name}</span>
                  <small>{customer.phone ? customer.phone : `#${customer.id}`}</small>
                </button>
              );
            })}
            {typedCustomerName && !matchedTypedCustomer ? (
              <button
                type="button"
                className="water-module-customer-option water-order-customer-option--create"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onCreateCustomer}
                disabled={creatingCustomer}
              >
                <span>Create "{typedCustomerName}"</span>
                <small>Press Enter</small>
              </button>
            ) : null}
          </div>
        ) : null
      ) : null}
      {creatingCustomer ? <small role="status">Saving customer…</small> : null}
      {createError ? <small role="alert">{createError}</small> : null}
      {showDirectoryError && directoryError ? <small role="alert">{directoryError}</small> : null}
    </div>
  );
}
