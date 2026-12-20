import { contentOfType, cmsConfigured } from "../lib/cms-source.js";
const originalFounder = {
  name: "Anthonia Nonye Tony-Dibie",
  role: "Founder & Executive Director",
  image: "/images/home/founder-anthonia.jpg",
  imageWidth: 1066,
  imageHeight: 1600,
  quote:
    "I wanted to create a judgment-free community space where people could simply come, release, breathe, and be heard.",
};

const originalTeam = [
  { name: "Dzifa Tay Ansah", role: "Programs Manager", image: "/images/team/dzifa-tay-ansah.jpg" },
  { name: "Emefa Adonu", role: "Operations & Strategy Lead", image: "/images/team/emefa-adonu.jpg" },
  { name: "Frances Acquaye", role: "Director of Legal Affairs", image: "/images/team/frances-acquaye.jpg" },
  { name: "Basilila Nanbigne Adu-Wusu", role: "Fundraising Lead", image: "/images/team/basilila-nanbigne-adu-wusu.jpg" },
  { name: "Maame Ebe Ackah", role: "Project Management & Special Projects Lead", image: "/images/team/maame-ebe-ackah.jpg" },
  { name: "Marian Roberts", role: "Communication Lead", image: "/images/team/marian-roberts.jpg" },
  { name: "Ruby Adeley", role: "Volunteer & Administrative Lead", image: "/images/team/ruby-adeley.jpg" },
  { name: "Vivienne Aklasi", role: "Outreach Coordinator", image: "/images/team/vivienne-aklasi.jpg" },
];
const cmsTeam = cmsConfigured ? await contentOfType("teamMember") : [];
const present = member=>({...member,image:`${member.image.url}?w=800&auto=format`,imageWidth:member.image.width,imageHeight:member.image.height,alt:member.image.alt});
const founderRecord = cmsTeam.find(member=>member.isFounder);
if (cmsConfigured && cmsTeam.length && !founderRecord) throw new Error("Choose the founder in Site settings before deploying TTNGH");
export const founder = cmsConfigured ? present(founderRecord) : originalFounder;
export const team = cmsConfigured ? cmsTeam.filter(member=>!member.isFounder).map(present) : originalTeam;
