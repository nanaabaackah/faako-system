import { mkdir, writeFile, cp, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifestDigest } from "./publication.js";
import { contentForPage, pageSchema } from "./schema.js";
import sharp from "../media/sharp.js";
import { createHash } from "node:crypto";

export async function preparePublication(job, media, directory, { approvedBaseline = false } = {}) {
  const publicDirectory = path.join(directory, "public");
  await cp(
    fileURLToPath(
      new URL("../../../travel-with-ease-web/public/", import.meta.url),
    ),
    publicDirectory,
    { recursive: true },
  );
  await mkdir(path.join(publicDirectory, "media"), { recursive: true });
  // Missing CMS rows preserve the version-controlled, approved release pinned
  // by the worker's source SHA. Explicit null rows still unpublish a section.
  const approvedPages=JSON.parse(await readFile(new URL("../../../travel-with-ease-web/content/approved-public-release.json", import.meta.url), "utf8")).pages;
  // Version 2 manifests are complete environment snapshots. They must fail
  // closed instead of silently restoring repository defaults.
  const baselinePages = (job.manifest.schemaVersion || 1) >= 2 ? job.manifest.baseline : approvedPages;
  if ((job.manifest.schemaVersion || 1) >= 2 && (!baselinePages || typeof baselinePages !== "object")) throw new Error("Publication baseline is missing.");
  const pages = approvedBaseline ? structuredClone(baselinePages) : {};
  const imageFor = async (imageId,fallback) => {
    let image = fallback?.image||null;
    let socialImage = fallback?.socialImage||null;
    if (imageId) {
      const stored = await media.get(imageId);
      if (stored.archived_at) throw new Error("Selected media is archived.");
      const filename = `${imageId}.webp`;
      const sources = [];
      for (const variant of stored.derivatives) {
        const variantFilename = `${imageId}-${variant.variant}.webp`;
        await writeFile(
          path.join(publicDirectory, "media", variantFilename),
          await media.store.get(variant.key),
          { mode: 0o600 },
        );
        if (!sources.some((source) => source.width === variant.width))
          sources.push({
            src: `/media/${variantFilename}`,
            width: variant.width,
          });
      }
      const source = await media.store.get(stored.derivatives.at(-1).key);
      await writeFile(path.join(publicDirectory, "media", filename), source, {
        mode: 0o600,
      });
      const variant = stored.derivatives.at(-1);
      image = {
        src: `/media/${filename}`,
        alt: stored.alt_text,
        width: variant.width,
        height: variant.height,
        sources,
        revision: createHash("sha256").update(source).digest("hex").slice(0, 16),
      };
      const socialFilename = `${imageId}-social.jpg`;
      await sharp(source)
        .rotate()
        .resize(1200, 630, { fit: "cover", position: "centre" })
        .jpeg({ quality: 88 })
        .toFile(path.join(publicDirectory, "media", socialFilename));
      socialImage = {
        src: `/media/${socialFilename}`,
        alt: stored.alt_text,
        width: 1200,
        height: 630,
      };
    }

    return { image, socialImage };
  };
  for (const item of job.manifest.pages) {
    pageSchema.parse(item.slug);
    if (!item.body) {
      pages[item.slug] = null;
      continue;
    }
    const body = contentForPage(item.slug, item.body);
    const placementFor=async placement=>placement?{...placement,image:(await imageFor(placement.imageId)).image,mobileImage:(await imageFor(placement.mobileImageId)).image}:undefined;
    const imagePlacements=Object.fromEntries(await Promise.all(Object.entries(body.imagePlacements).map(async([key,value])=>[key,await placementFor(value)])));
    const entries=await Promise.all(body.entries.map(async entry=>({...entry,imagePlacement:await placementFor(entry.imagePlacement)})));
    const { image, socialImage } = await imageFor(body.imageId,baselinePages[item.slug]);
    const tips = await Promise.all(
      body.tips.map(async (tip) => ({
        ...tip,
        ...(await imageFor(tip.imagePlacement?.imageId||tip.imageId,baselinePages[item.slug]?.tips?.find(record=>record.slug===tip.slug))),
        imagePlacement:await placementFor(tip.imagePlacement),
      })),
    );
    const records = async (items,key) =>
      Promise.all(items.map(async (record) => {
        const approved = baselinePages[item.slug]?.[key]?.find(candidate =>
          record.id ? candidate.id === record.id : candidate.slug === record.slug);
        const managedGallery = await Promise.all(record.galleryImageIds.map(async id => (await imageFor(id)).image));
        return {
          ...record,
          ...(await imageFor(record.imagePlacement?.imageId || record.imageId, record.retainApprovedImage ? approved : undefined)),
          imagePlacement: await placementFor(record.imagePlacement),
          gallery: managedGallery.length || !record.retainApprovedGallery ? managedGallery : (approved?.gallery || []),
        };
      }));
    const branding = {
      headingFont: body.branding.headingFont,
      bodyFont: body.branding.bodyFont,
      ...(body.branding.logoSizes ? { logoSizes: body.branding.logoSizes } : {}),
      ...(body.branding.colors ? { colors: body.branding.colors } : {}),
      ...(body.branding.buttonShape ? { buttonShape: body.branding.buttonShape } : {}),
      ...(body.branding.buttonRadius !== undefined ? { buttonRadius: body.branding.buttonRadius } : {}),
      headerLogo: (await imageFor(body.branding.headerLogoId)).image,
      scrolledLogo: (await imageFor(body.branding.scrolledLogoId)).image,
      footerLogo: (await imageFor(body.branding.footerLogoId)).image,
      ...(body.branding.footerLogoSet === true ? { footerLogoSet: true } : {}),
      favicon: (await imageFor(body.branding.faviconId)).image,
      socialImage: (await imageFor(body.branding.socialImageId)).socialImage,
    };
    const accreditations = await Promise.all(body.accreditations.map(async entry => ({ ...entry, logo: (await imageFor(entry.logoId)).image })));
    const packages = await records(body.packages,'packages');
    const articles = await records(body.articles,'articles');
    pages[item.slug] = {
      ...body,
      entries,
      imagePlacements,
      branding,
      tips,
      packages,
      articles,
      accreditations,
      image,
      socialImage,
    };
  }
  const marker = {
    jobId: job.id,
    sourceSha: job.source_sha,
    digest: manifestDigest(job.manifest),
  };
  const snapshot = path.join(directory, "snapshot.json");
  // The snapshot contains only selected public fields, never sessions, rights evidence or object keys.
  await writeFile(snapshot, JSON.stringify({ version: 1, pages }), {
    mode: 0o600,
  });
  await writeFile(
    path.join(publicDirectory, "twe-publication.json"),
    JSON.stringify(marker),
    { mode: 0o600 },
  );
  return { snapshot, publicDirectory, marker };
}

export async function verifyPublishedMarker(origin, expected, fetcher = fetch) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== "https:")
    throw new Error("Publication verification requires an exact HTTPS origin.");
  const response = await fetcher(new URL("/twe-publication.json", url), {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Publication marker is unavailable.");
  const marker = await response.json();
  if (
    marker.jobId !== expected.jobId ||
    marker.sourceSha !== expected.sourceSha ||
    marker.digest !== expected.digest
  )
    throw new Error("Deployed marker does not match this publication.");
}
