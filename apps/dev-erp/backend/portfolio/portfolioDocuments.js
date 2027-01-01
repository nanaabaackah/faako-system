import crypto from "node:crypto";
import { PortfolioError, portfolioChecksum } from "./portfolioStore.js";

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
const RESUME_KIND = "RESUME";

// A real PDF starts with "%PDF-" and ends with an "%%EOF" marker near the end.
export const checkResumePdf = (bytes) => {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new PortfolioError(400, "Choose a PDF file to upload.");
  if (bytes.length > RESUME_MAX_BYTES) throw new PortfolioError(413, "The PDF is larger than 5 MB.");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-" || !bytes.subarray(-1024).toString("latin1").includes("%%EOF")) {
    throw new PortfolioError(415, "That file is not a PDF.");
  }
  return bytes;
};

// Only a readable name is kept, for display; the site's link keeps its own address.
const cleanFileName = (value) => {
  const name = String(value || "").replace(/[^\w .()-]+/g, "").trim().slice(0, 120);
  return name.toLowerCase().endsWith(".pdf") ? name : "resume.pdf";
};

export const createPortfolioDocuments = ({ prisma }) => {
  const draftResumeChecksum = async (organizationId) => {
    const draft = await prisma.portfolioContent.findUnique({ where: { organizationId }, select: { draft: true } });
    if (!draft) throw new PortfolioError(404, "Import the site content first.");
    return portfolioChecksum(draft.draft.resume);
  };

  return {
    /** The résumé PDF's details, and whether the résumé text changed since it was uploaded. */
    getResume: async (organizationId) => {
      const row = await prisma.portfolioDocument.findUnique({
        where: { organizationId_kind: { organizationId, kind: RESUME_KIND } },
        select: { fileName: true, size: true, checksum: true, resumeChecksum: true, uploadedById: true, updatedAt: true },
      });
      if (!row) return { document: null };
      const [current, uploader] = await Promise.all([
        draftResumeChecksum(organizationId).catch(() => null),
        row.uploadedById ? prisma.user.findFirst({ where: { id: row.uploadedById, organizationId }, select: { fullName: true } }) : null,
      ]);
      return {
        document: {
          fileName: row.fileName, size: row.size, checksum: row.checksum, uploadedAt: row.updatedAt,
          uploadedBy: uploader?.fullName ?? null, outdated: current !== null && current !== row.resumeChecksum,
        },
      };
    },

    readResumeFile: async (organizationId) => {
      const row = await prisma.portfolioDocument.findUnique({ where: { organizationId_kind: { organizationId, kind: RESUME_KIND } }, select: { bytes: true, fileName: true } });
      if (!row) throw new PortfolioError(404, "No résumé PDF has been uploaded.");
      return { bytes: Buffer.from(row.bytes), fileName: row.fileName };
    },

    /** Replaces the résumé PDF, remembering the résumé text it was made from. */
    saveResume: async ({ organizationId, userId }, bytes, fileName) => {
      checkResumePdf(bytes);
      const resumeChecksum = await draftResumeChecksum(organizationId);
      const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
      const data = { fileName: cleanFileName(fileName), contentType: "application/pdf", size: bytes.length, bytes, checksum, resumeChecksum, uploadedById: userId ?? null };
      await prisma.portfolioDocument.upsert({
        where: { organizationId_kind: { organizationId, kind: RESUME_KIND } },
        update: data,
        create: { organizationId, kind: RESUME_KIND, ...data },
      });
      return { fileName: data.fileName, size: data.size, checksum };
    },
  };
};
