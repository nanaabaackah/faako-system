import "../styles/profile-avatar.css";

const initialsFor = (name, email) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length) return (parts[0][0] + (parts.at(-1)?.[0] || "")).toUpperCase();
  return String(email || "S").slice(0, 2).toUpperCase();
};

export default function ProfileAvatar({ user, size = "medium" }) {
  const label = user?.displayName || user?.email || "Staff account";
  return <span className={`twe-profile-avatar is-${size}`} role="img" aria-label={label}>
    {user?.photoUrl ? <img src={user.photoUrl} alt="" /> : <span aria-hidden="true">{initialsFor(user?.displayName, user?.email)}</span>}
  </span>;
}
