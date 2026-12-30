import sharp from "sharp";

// libvips sizes its thread pool to the host CPU count, which on Railway is the
// shared host, not this container, and each thread holds its own pixel
// buffers. Uploads are processed one at a time, so one thread is enough, and
// the operation cache only keeps decoded images that are never reused.
// Set once on import; these settings are process-wide.
sharp.concurrency(1);
sharp.cache(false);

export default sharp;
