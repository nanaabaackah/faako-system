import sharp from "../media/sharp.js";
import { z } from "zod";
import { ContentError } from "../content/schema.js";

const optionalText = (max) => z.string().trim().max(max).transform(value => value || null);
export const profileSchema = z.object({
  firstName: optionalText(80),
  lastName: optionalText(80),
  preferredName: optionalText(120),
  telephone: z.string().trim().max(32).refine(value => !value || /^[+()\d .-]{5,32}$/.test(value), "Enter a valid telephone number.").transform(value => value || null),
  appearance: z.enum(["light", "dark", "system"]),
}).strict();

export const profileDisplayName = (profile, email = "") =>
  profile?.preferred_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || email || "Staff account";

export const staffReference = (userId) => userId
  ? `STAFF-${String(userId).replaceAll("-", "").slice(0, 12).toUpperCase()}`
  : null;

export const profileDto = (profile, email = "") => ({
  reference: profile?.staff_reference || staffReference(profile?.user_id || profile?.id),
  firstName: profile?.first_name || "",
  lastName: profile?.last_name || "",
  preferredName: profile?.preferred_name || "",
  telephone: profile?.telephone || "",
  appearance: profile?.appearance || "system",
  displayName: profileDisplayName(profile, email),
  hasPhoto: Boolean(profile?.has_photo ?? profile?.photo_webp),
  photoUrl: (profile?.has_photo ?? profile?.photo_webp) ? `/api/auth/profile/photo?v=${encodeURIComponent(profile?.photo_updated_at || profile?.updated_at || "1")}` : null,
  updatedAt: profile?.updated_at || null,
});

export const sessionUserDto = (staff) => ({
  reference: staff.reference,
  role: staff.role,
  permissions: staff.permissions,
  email: staff.email || "",
  emailVerified: staff.emailVerified === true,
  firstName: staff.firstName,
  lastName: staff.lastName,
  preferredName: staff.preferredName,
  telephone: staff.telephone,
  appearance: staff.appearance,
  displayName: staff.displayName,
  hasPhoto: staff.hasPhoto,
  photoUrl: staff.photoUrl,
  updatedAt: staff.updatedAt,
  workspace: "Travel With Ease",
  ...(staff.role === "platform_admin" ? {
    technicalDetails: { userId: staff.id, organisationId: staff.organisationId },
  } : {}),
});

export async function prepareProfilePhoto(bytes, contentType) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 3 * 1024 * 1024)
    throw new ContentError(413, "validation_error", "Choose a profile photograph up to 3 MiB.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType))
    throw new ContentError(400, "validation_error", "Choose a JPEG, PNG or WebP photograph.");
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning", animated: false });
    const metadata = await image.metadata();
    if ((metadata.pages || 1) !== 1) throw new Error("Animated image");
    const output = await image.rotate().resize(512, 512, { fit: "cover", position: "attention" })
      .webp({ quality: 82 }).toBuffer();
    if (output.length > 512 * 1024) throw new ContentError(400, "validation_error", "This photograph could not be reduced safely.");
    return output;
  } catch (error) {
    if (error instanceof ContentError) throw error;
    throw new ContentError(400, "validation_error", "This photograph could not be processed.");
  }
}
