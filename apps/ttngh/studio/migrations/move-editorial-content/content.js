// Content moved out of the website code (src/content/gallery.json, press.js and
// event-stories.js) so editors can manage it in Sanity. Only the move script
// reads this file; the website reads the CMS. Images are paths under
// apps/ttngh/public. Copy is unchanged from the site.

const gallery = (file, alt) => ({ file: `images/gallery/${file}`, alt });
const archive = (name, alt) => ({ file: `images/refresh/${name}-1600.webp`, alt });

export const galleryAlbums = [
  {
    slug: "african-science-academy",
    title: "African Science Academy",
    summary: "Moments from TTNGH's visit to African Science Academy.",
    // Evidence recorded when the album was added: Drive folder 1WVxFOwl4KLWFrRrkntCZjVeo5NTBPLvi.
    // Public name confirmed by the client; library publication consent confirmed in the project conversation.
    photos: [
      gallery("asa-3.webp", "Two people holding a TTNGH photo frame outside African Science Academy"),
      gallery("asa-4.webp", "A person wearing a TTNGH shirt seated beside a display banner"),
      gallery("asa-2.webp", "Three people wearing TTNGH shirts smiling together in a classroom"),
      gallery("asa-1.webp", "A person wearing a TTNGH shirt seated beside a classroom whiteboard"),
      gallery("asa-0.webp", "A person wearing a TTNGH shirt standing outside a building near a TTNGH banner"),
    ],
  },
  {
    slug: "odorgonno-nilee-consult",
    title: "Odorgonno Senior High School · Nilee Consult × TTNGH",
    summary: "Photographs from the school engagement with Nilee Consult and The Thriving Network GH.",
    // Evidence: Drive folder 1UDtpJqS3m5inb_vxSa2RM3o2CoNk6Ii3. School and collaboration corroborated by the
    // Pulse Ghana and Yemmey coverage; library publication consent confirmed in the project conversation, including minors.
    photos: [
      gallery("nilee-4.webp", "A student in a yellow school shirt holding a microphone among seated students"),
      gallery("nilee-3.webp", "Students seated side by side during the school session"),
      gallery("nilee-0.webp", "A speaker in a green Nilee Consult shirt holding a microphone and phone"),
      gallery("nilee-1.webp", "Students seated in rows applauding during the school session"),
      gallery("nilee-2.webp", "Students seated together and looking toward the front of the hall"),
    ],
  },
];

const album = slug => galleryAlbums.find(item => item.slug === slug);
const photo = (slug, file) => album(slug).photos.find(item => item.file === `images/gallery/${file}`);

// Dates come from the publishers' own report addresses (owner decision, 27 Dec 2026).
export const mediaCoverage = [
  {
    slug: "mental-health-education-odorgonno",
    publisher: "Pulse Ghana",
    publishedAt: "2026-10-22",
    title: "Mental health education at Odorgonno Senior High School",
    summary: "Pulse Ghana reports on Nilee Consult and The Thriving Network's school session, covering open conversations and seeking support.",
    reportUrl: "https://www.pulse.com.gh/story/nilee-consult-promotes-mental-health-awareness-among-odorgonno-shs-students-2026102210392157890",
    image: photo("odorgonno-nilee-consult", "nilee-0.webp"),
    supportingImage: photo("odorgonno-nilee-consult", "nilee-1.webp"),
    gallery: "odorgonno-nilee-consult",
    paragraphs: [
      "Nilee Consult and The Thriving Network brought mental health education to Odorgonno Senior High School. Pulse Ghana's report describes a session designed to make it easier for young people to talk about emotional difficulties and seek support.",
      "The discussion addressed pressures students can face, including schoolwork, confidence and social media. It encouraged students to listen to one another without judgement and approach trusted adults or appropriate professionals when support is needed.",
      "The collaboration placed open conversation and empathy at the centre of the school engagement. Read Pulse Ghana's full report for its interviews and account of the session.",
    ],
  },
  {
    slug: "nilee-ttngh-school-engagement",
    publisher: "Yemmey",
    publishedAt: "2026-10-28",
    title: "Coverage of the Nilee Consult and TTNGH collaboration",
    summary: "Yemmey shares a report and photographs from the Odorgonno school engagement, highlighting mental health awareness and peer support.",
    reportUrl: "https://yemmey.com/2026/10/28/nilee-consult-thriving-network-promote-mental-health-awareness-among-odorgonno-shs-students-photos-speak/",
    image: photo("odorgonno-nilee-consult", "nilee-2.webp"),
    supportingImage: photo("odorgonno-nilee-consult", "nilee-0.webp"),
    gallery: "odorgonno-nilee-consult",
    paragraphs: [
      "Yemmey documents the collaboration between Nilee Consult and The Thriving Network at Odorgonno Senior High School, with a report and photographs from the engagement.",
      "Its account highlights conversations about recognising emotional difficulties, treating peers with care and asking for help. Students were encouraged to avoid gossip and teasing, and to respond with empathy when a friend may need support.",
      "The report also describes the partnership's focus on reducing stigma around mental health. The photographs on this page come from TTNGH's approved event library; visit Yemmey for the publisher's complete story and photo coverage.",
    ],
  },
];

// Editorial recaps, not scheduled events: no dates or calendar entries.
export const eventStories = [
  {
    slug: "african-science-academy",
    title: "TTNGH at African Science Academy",
    summary: "A photographic look at TTNGH's visit to African Science Academy.",
    image: photo("african-science-academy", "asa-2.webp"),
    photos: album("african-science-academy").photos,
    gallery: "african-science-academy",
    links: [],
    paragraphs: ["Explore moments from TTNGH's visit to African Science Academy, documented in the organisation's approved photography.", "The collection brings together photographs from inside the classroom and outside the school, including the TTNGH team and its display materials."],
  },
  {
    slug: "odorgonno-nilee-consult",
    title: "Odorgonno school engagement with Nilee Consult",
    summary: "Nilee Consult and TTNGH came together for a school engagement focused on mental health awareness.",
    image: photo("odorgonno-nilee-consult", "nilee-2.webp"),
    photos: album("odorgonno-nilee-consult").photos,
    gallery: "odorgonno-nilee-consult",
    links: [{ href: "/news/coverage/mental-health-education-odorgonno", label: "Read the Pulse Ghana coverage" }, { href: "/news/coverage/nilee-ttngh-school-engagement", label: "Read the Yemmey coverage" }],
    paragraphs: ["The school engagement with Nilee Consult and The Thriving Network GH brought mental health awareness to Odorgonno Senior High School.", "Photographs from the session show speakers, students listening and applauding, and a student taking the microphone. Read the related coverage for more context about the collaboration."],
  },
  {
    slug: "vision-with-clarity",
    title: "Vision with Clarity",
    summary: "Reflection, intentional planning and connection through TTNGH's annual well-being programme.",
    image: archive("vision-gathering", "People gathered around tables at Vision with Clarity"),
    photos: [archive("vision-reflection", "Participants writing at a table during Vision with Clarity")],
    links: [],
    paragraphs: ["Launched in 2026, Vision with Clarity is TTNGH's annual reflection and well-being programme.", "It brings participants together for guided reflection, intentional planning, facilitated learning, connection, and a renewed focus on personal well-being."],
  },
  {
    slug: "tema-school-outreach",
    title: "Mental health education in Tema",
    summary: "School outreach at Presbyterian Senior High School, Tema.",
    image: archive("tema-school-audience", "Students seated together during TTNGH's school outreach in Tema"),
    photos: [archive("tema-school-speaker", "A speaker addressing students during the Tema school programme")],
    links: [],
    paragraphs: ["TTNGH's documented community outreach includes a mental health education programme at Presbyterian Senior High School, Tema.", "School outreach is part of the organisation's wider education work, alongside workshops and seminars for workplaces, churches and community centres."],
  },
];
