import { ERPDrawer } from "@faako/ui";
import BookingSettings from "./BookingSettings";

const BookingSettingsDrawer = ({ onClose, ...props }) => (
  <ERPDrawer open className="booking-settings" title="Appointment settings" closeLabel="Close appointment settings" onClose={onClose}>
    <BookingSettings {...props} />
  </ERPDrawer>
);

export default BookingSettingsDrawer;
