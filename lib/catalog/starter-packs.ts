/**
 * Starter packs: ready-made service lines (with matching keywords) for the
 * kinds of work clients bid for. A new org picks one or more at signup, and
 * admins can add more later from Settings → Matching. Nothing here is
 * Globecon-specific except the "tech" pack, which reuses Globecon's lines.
 *
 * Keyword rules (see lib/matching): whole-word, case-insensitive, +10 per hit.
 * Prefer specific phrases; a bare word like "supply" or "works" would match
 * almost every notice.
 */
import {
  GLOBECON_SERVICE_LINES,
  type CatalogServiceLine,
} from "@/lib/catalog/service-lines";

export type StarterPack = {
  id: string;
  name: string;
  description: string;
  /** Turn on the "needs a technology signal" rule when this pack is chosen. */
  techFocused?: boolean;
  serviceLines: CatalogServiceLine[];
};

export const STARTER_PACKS: StarterPack[] = [
  {
    id: "ict-digital",
    name: "ICT & digital",
    description:
      "Software, systems integration, cloud, networks, cybersecurity, data and digital transformation.",
    techFocused: true,
    serviceLines: GLOBECON_SERVICE_LINES,
  },
  {
    id: "construction-works",
    name: "Construction & civil works",
    description:
      "Buildings, roads, bridges, water and sanitation works, renovation and maintenance works.",
    serviceLines: [
      {
        name: "Building Construction",
        slug: "building-construction",
        keywords: [
          "construction of",
          "proposed construction",
          "building works",
          "erection and completion",
          "construction and completion",
          "office block",
          "classroom construction",
          "storey building",
        ],
      },
      {
        name: "Roads & Bridges",
        slug: "roads-bridges",
        keywords: [
          "road construction",
          "road rehabilitation",
          "road maintenance",
          "upgrading to bitumen",
          "bitumen standard",
          "gravelling",
          "periodic maintenance",
          "bridge construction",
          "footbridge",
          "culverts",
        ],
      },
      {
        name: "Water & Sanitation Works",
        slug: "water-sanitation-works",
        keywords: [
          "water supply works",
          "borehole drilling",
          "drilling and equipping",
          "water pipeline",
          "sewerage",
          "sewer line",
          "water treatment works",
          "dam construction",
          "water pan",
          "irrigation works",
        ],
      },
      {
        name: "Renovation & Maintenance Works",
        slug: "renovation-maintenance-works",
        keywords: [
          "renovation of",
          "refurbishment of",
          "rehabilitation of",
          "reroofing",
          "painting works",
          "plumbing works",
          "electrical installation works",
          "fencing works",
          "civil works",
        ],
      },
      {
        name: "Design & Supervision",
        slug: "design-supervision",
        keywords: [
          "design and supervision",
          "construction supervision",
          "detailed engineering design",
          "quantity surveying",
          "bills of quantities",
          "structural design",
          "architectural design",
          "feasibility study",
        ],
      },
    ],
  },
  {
    id: "supplies-goods",
    name: "Supplies & equipment",
    description:
      "Supply and delivery of goods: office supplies, furniture, vehicles, equipment and general items.",
    serviceLines: [
      {
        name: "Office Supplies & Stationery",
        slug: "office-supplies-stationery",
        keywords: [
          "stationery",
          "office supplies",
          "printing paper",
          "toner cartridges",
          "printed materials",
          "branded materials",
        ],
      },
      {
        name: "Furniture & Fittings",
        slug: "furniture-fittings",
        keywords: [
          "office furniture",
          "school furniture",
          "supply of furniture",
          "desks and chairs",
          "furniture and fittings",
        ],
      },
      {
        name: "Vehicles & Spare Parts",
        slug: "vehicles-spare-parts",
        keywords: [
          "motor vehicle",
          "motor vehicles",
          "supply of vehicles",
          "spare parts",
          "tyres and tubes",
          "motorcycles",
          "fuel and lubricants",
        ],
      },
      {
        name: "Equipment & Machinery",
        slug: "equipment-machinery",
        keywords: [
          "supply and delivery of equipment",
          "machinery",
          "generator",
          "plant and equipment",
          "workshop equipment",
          "laboratory equipment",
        ],
      },
      {
        name: "General Supplies",
        slug: "general-supplies",
        keywords: [
          "supply and delivery",
          "supply, delivery",
          "framework agreement for supply",
          "prequalification of suppliers",
          "registration of suppliers",
          "uniforms",
          "foodstuffs",
          "cleaning materials",
        ],
      },
    ],
  },
  {
    id: "health-medical",
    name: "Health & medical",
    description:
      "Medical supplies, pharmaceuticals, lab and hospital equipment, and health services.",
    serviceLines: [
      {
        name: "Pharmaceuticals",
        slug: "pharmaceuticals",
        keywords: [
          "pharmaceuticals",
          "pharmaceutical products",
          "drugs and medicines",
          "essential medicines",
          "vaccines",
          "antiretroviral",
        ],
      },
      {
        name: "Medical Supplies & Equipment",
        slug: "medical-supplies-equipment",
        keywords: [
          "medical supplies",
          "medical equipment",
          "non-pharmaceutical",
          "hospital equipment",
          "surgical",
          "diagnostic equipment",
          "medical devices",
          "personal protective equipment",
        ],
      },
      {
        name: "Laboratory Supplies",
        slug: "laboratory-supplies",
        keywords: [
          "laboratory reagents",
          "laboratory supplies",
          "lab reagents",
          "test kits",
          "laboratory consumables",
        ],
      },
      {
        name: "Health Services",
        slug: "health-services",
        keywords: [
          "medical cover",
          "medical insurance",
          "health services",
          "clinical services",
          "community health",
          "health facility",
        ],
      },
    ],
  },
  {
    id: "consultancy-advisory",
    name: "Consultancy & advisory",
    description:
      "Studies, evaluations, audits, policy work, training and technical assistance.",
    serviceLines: [
      {
        name: "Studies & Assessments",
        slug: "studies-assessments",
        keywords: [
          "baseline survey",
          "baseline study",
          "needs assessment",
          "feasibility study",
          "market assessment",
          "situational analysis",
          "mapping study",
        ],
      },
      {
        name: "Monitoring & Evaluation",
        slug: "monitoring-evaluation",
        keywords: [
          "monitoring and evaluation",
          "mid-term evaluation",
          "midterm review",
          "final evaluation",
          "end-term evaluation",
          "impact evaluation",
          "M&E",
        ],
      },
      {
        name: "Audit & Financial Advisory",
        slug: "audit-financial-advisory",
        keywords: [
          "audit services",
          "external audit",
          "internal audit",
          "financial audit",
          "forensic audit",
          "tax advisory",
          "financial advisory",
        ],
      },
      {
        name: "Policy & Strategy",
        slug: "policy-strategy",
        keywords: [
          "strategic plan",
          "policy development",
          "policy review",
          "development of a strategy",
          "legal framework",
          "regulations review",
        ],
      },
      {
        name: "Training & Technical Assistance",
        slug: "training-technical-assistance",
        keywords: [
          "technical assistance",
          "capacity building",
          "training of trainers",
          "training services",
          "consultancy services",
          "individual consultant",
          "expression of interest for consultancy",
        ],
      },
    ],
  },
  {
    id: "security-facilities",
    name: "Security & facility services",
    description:
      "Guarding, cleaning, catering, waste, pest control and facility management.",
    serviceLines: [
      {
        name: "Security Services",
        slug: "security-services",
        keywords: [
          "security services",
          "guarding services",
          "security guards",
          "CCTV",
          "alarm response",
          "access control",
        ],
      },
      {
        name: "Cleaning & Hygiene",
        slug: "cleaning-hygiene",
        keywords: [
          "cleaning services",
          "sanitary services",
          "fumigation",
          "pest control",
          "garbage collection",
          "waste management",
          "hygiene services",
        ],
      },
      {
        name: "Catering",
        slug: "catering",
        keywords: [
          "catering services",
          "provision of meals",
          "conference facilities",
          "hotel services",
          "accommodation and conference",
        ],
      },
      {
        name: "Facility Management",
        slug: "facility-management",
        keywords: [
          "facility management",
          "maintenance of lifts",
          "air conditioning maintenance",
          "gardening services",
          "landscaping",
          "grounds maintenance",
        ],
      },
    ],
  },
  {
    id: "transport-logistics",
    name: "Transport & logistics",
    description:
      "Freight, haulage, courier, travel, clearing and forwarding, and fleet services.",
    serviceLines: [
      {
        name: "Freight & Haulage",
        slug: "freight-haulage",
        keywords: [
          "transport services",
          "transportation of",
          "haulage",
          "freight",
          "trucking",
          "distribution of",
          "transport and distribution",
        ],
      },
      {
        name: "Clearing & Forwarding",
        slug: "clearing-forwarding",
        keywords: [
          "clearing and forwarding",
          "customs clearance",
          "shipping agent",
          "logistics services",
          "warehousing",
          "storage services",
        ],
      },
      {
        name: "Courier & Postal",
        slug: "courier-postal",
        keywords: [
          "courier services",
          "postal services",
          "parcel delivery",
          "mail delivery",
        ],
      },
      {
        name: "Travel & Fleet",
        slug: "travel-fleet",
        keywords: [
          "air ticketing",
          "travel agency",
          "travel management",
          "vehicle hire",
          "car hire",
          "fleet management",
          "bus hire",
        ],
      },
    ],
  },
  {
    id: "energy-environment",
    name: "Energy & environment",
    description:
      "Solar, power, electrification, environmental and climate work.",
    serviceLines: [
      {
        name: "Solar & Renewable Energy",
        slug: "solar-renewable-energy",
        keywords: [
          "solar",
          "photovoltaic",
          "renewable energy",
          "mini-grid",
          "solar water heating",
          "wind energy",
        ],
      },
      {
        name: "Power & Electrification",
        slug: "power-electrification",
        keywords: [
          "electrification",
          "power line",
          "transmission line",
          "substation",
          "street lighting",
          "electrical works",
        ],
      },
      {
        name: "Environment & Climate",
        slug: "environment-climate",
        keywords: [
          "environmental impact assessment",
          "ESIA",
          "climate change",
          "climate resilience",
          "tree planting",
          "environmental audit",
        ],
      },
    ],
  },
  {
    id: "agriculture-food",
    name: "Agriculture & food",
    description:
      "Farm inputs, livestock, agro-processing, irrigation and food security.",
    serviceLines: [
      {
        name: "Farm Inputs",
        slug: "farm-inputs",
        keywords: [
          "fertilizer",
          "fertiliser",
          "certified seeds",
          "agrochemicals",
          "farm inputs",
          "seedlings",
        ],
      },
      {
        name: "Livestock & Veterinary",
        slug: "livestock-veterinary",
        keywords: [
          "livestock",
          "veterinary",
          "animal feeds",
          "vaccination of livestock",
          "dairy",
          "poultry",
        ],
      },
      {
        name: "Agro-processing & Food Security",
        slug: "agro-processing-food-security",
        keywords: [
          "agro-processing",
          "value addition",
          "food security",
          "post-harvest",
          "cold storage",
          "food relief",
        ],
      },
    ],
  },
  {
    id: "printing-media",
    name: "Printing, media & events",
    description:
      "Printing, advertising, branding, communications and event management.",
    serviceLines: [
      {
        name: "Printing & Branding",
        slug: "printing-branding",
        keywords: [
          "printing services",
          "printing of",
          "branding services",
          "branded merchandise",
          "promotional materials",
          "signage",
        ],
      },
      {
        name: "Advertising & Communications",
        slug: "advertising-communications",
        keywords: [
          "advertising services",
          "media buying",
          "public relations",
          "communication strategy",
          "documentary",
          "video production",
        ],
      },
      {
        name: "Events",
        slug: "events",
        keywords: [
          "event management",
          "events management",
          "exhibition",
          "tents and chairs",
          "public address system",
        ],
      },
    ],
  },
];

export function getStarterPack(id: string): StarterPack | undefined {
  return STARTER_PACKS.find((pack) => pack.id === id);
}

export function isStarterPackId(id: string): boolean {
  return STARTER_PACKS.some((pack) => pack.id === id);
}

/** Lines from several packs, without duplicate slugs. */
export function serviceLinesForPacks(ids: string[]): CatalogServiceLine[] {
  const bySlug = new Map<string, CatalogServiceLine>();
  for (const id of ids) {
    for (const line of getStarterPack(id)?.serviceLines ?? []) {
      if (!bySlug.has(line.slug)) bySlug.set(line.slug, line);
    }
  }
  return [...bySlug.values()];
}

/** Summary safe to send to the browser. */
export function starterPackSummaries() {
  return STARTER_PACKS.map((pack) => ({
    id: pack.id,
    name: pack.name,
    description: pack.description,
    techFocused: Boolean(pack.techFocused),
    lineCount: pack.serviceLines.length,
    examples: pack.serviceLines.slice(0, 4).map((line) => line.name),
  }));
}

export type StarterPackSummary = ReturnType<typeof starterPackSummaries>[number];
