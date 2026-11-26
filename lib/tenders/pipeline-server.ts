import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "@/lib/db";
import {
  countries,
  orgMemberships,
  regions,
  serviceLines,
  sources,
  tenderServiceLineMatches,
  tenders,
  users,
} from "@/lib/db/schema";
import {
  PIPELINE_KEYS,
  PIPELINE_STATUSES,
  readPipeline,
  type PipelineState,
  type PipelineStatus,
} from "@/lib/tenders/pipeline";

export type TenderDetail = {
  id: number;
  title: string;
  titleEn: string | null;
  description: string | null;
  descriptionEn: string | null;
  sourceLang: string | null;
  referenceId: string;
  projectLabel: string;
  category: string;
  deadline: Date;
  hasHardDeadline: boolean;
  url: string | null;
  listingState: string;
  sourceStatus: string | null;
  matchScore: number;
  relevanceReason: string | null;
  saved: boolean;
  createdAt: Date;
  sourceName: string;
  sourceColor: string;
  location: string | null;
  matchedLines: Array<{ name: string; score: number }>;
  pipeline: PipelineState;
};

export async function getTenderDetail(
  orgId: number,
  tenderId: number,
): Promise<TenderDetail | null> {
  const db = getDb();
  if (!db) return null;

  const [row] = await db
    .select({
      id: tenders.id,
      title: tenders.title,
      titleEn: tenders.titleEn,
      description: tenders.description,
      descriptionEn: tenders.descriptionEn,
      sourceLang: tenders.sourceLang,
      referenceId: tenders.referenceId,
      projectLabel: tenders.projectLabel,
      category: tenders.category,
      deadline: tenders.deadline,
      hasHardDeadline: tenders.hasHardDeadline,
      url: tenders.url,
      listingState: tenders.listingState,
      sourceStatus: tenders.sourceStatus,
      matchScore: tenders.matchScore,
      relevanceReason: tenders.relevanceReason,
      saved: tenders.saved,
      createdAt: tenders.createdAt,
      customFields: tenders.customFields,
      sourceName: sources.name,
      sourceColor: sources.color,
      regionLabel: tenders.regionLabel,
      countryLabel: tenders.countryLabel,
      regionName: regions.name,
      countryName: countries.name,
    })
    .from(tenders)
    .innerJoin(sources, eq(tenders.sourceId, sources.id))
    .leftJoin(regions, eq(tenders.regionId, regions.id))
    .leftJoin(countries, eq(tenders.countryId, countries.id))
    .where(and(eq(tenders.id, tenderId), eq(tenders.orgId, orgId)))
    .limit(1);

  if (!row) return null;

  const matched = await db
    .select({ name: serviceLines.name, score: tenderServiceLineMatches.score })
    .from(tenderServiceLineMatches)
    .innerJoin(
      serviceLines,
      eq(serviceLines.id, tenderServiceLineMatches.serviceLineId),
    )
    .where(eq(tenderServiceLineMatches.tenderId, row.id))
    .orderBy(desc(tenderServiceLineMatches.score));

  const country = row.countryName ?? row.countryLabel;
  const region = row.regionName ?? row.regionLabel;
  const { customFields, regionLabel, countryLabel, regionName, countryName, ...rest } =
    row;
  void regionLabel;
  void countryLabel;
  void regionName;
  void countryName;

  return {
    ...rest,
    location: [country, region].filter(Boolean).join(", ") || null,
    matchedLines: matched,
    pipeline: readPipeline(customFields),
  };
}

export type PipelineCard = {
  id: number;
  title: string;
  titleEn: string | null;
  deadline: Date;
  /** False when the closing date is only an estimate. */
  hasHardDeadline: boolean;
  url: string | null;
  sourceName: string;
  sourceColor: string;
  pipeline: PipelineState;
};

/** Tenders the team has put on the pipeline, newest activity first. */
export async function listPipelineTenders(
  orgId: number,
): Promise<PipelineCard[]> {
  const db = getDb();
  if (!db) return [];

  const statusKey = PIPELINE_KEYS.status;
  const rows = await db
    .select({
      id: tenders.id,
      title: tenders.title,
      titleEn: tenders.titleEn,
      deadline: tenders.deadline,
      hasHardDeadline: tenders.hasHardDeadline,
      url: tenders.url,
      customFields: tenders.customFields,
      sourceName: sources.name,
      sourceColor: sources.color,
    })
    .from(tenders)
    .innerJoin(sources, eq(tenders.sourceId, sources.id))
    .where(
      and(
        eq(tenders.orgId, orgId),
        inArray(
          sql<string>`${tenders.customFields} ->> ${statusKey}`,
          PIPELINE_STATUSES.map((status) => status.id),
        ),
      ),
    )
    .orderBy(asc(tenders.deadline))
    .limit(500);

  return rows.map(({ customFields, ...row }) => ({
    ...row,
    pipeline: readPipeline(customFields),
  }));
}

export type TeamMemberOption = { id: number; name: string };

export async function listActiveTeamMembers(
  orgId: number,
): Promise<TeamMemberOption[]> {
  const db = getDb();
  if (!db) return [];
  return db
    .select({ id: users.id, name: users.name })
    .from(orgMemberships)
    .innerJoin(users, eq(users.id, orgMemberships.userId))
    .where(
      and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.isActive, true)),
    )
    .orderBy(asc(users.name));
}

export async function updateTenderPipeline(input: {
  orgId: number;
  tenderId: number;
  actorName: string;
  status?: PipelineStatus | null;
  ownerId?: number | null;
  notes?: string;
}): Promise<PipelineState | null> {
  const db = getDb();
  if (!db) throw new Error("Database not configured");

  if (input.ownerId != null) {
    const members = await db
      .select({ id: orgMemberships.userId })
      .from(orgMemberships)
      .where(
        and(
          eq(orgMemberships.orgId, input.orgId),
          eq(orgMemberships.isActive, true),
          inArray(orgMemberships.userId, [input.ownerId]),
        ),
      )
      .limit(1);
    if (members.length === 0) {
      throw new Error("That person isn't an active member of this workspace.");
    }
  }

  const patch: Record<string, string | number | null> = {
    [PIPELINE_KEYS.updatedAt]: new Date().toISOString(),
    [PIPELINE_KEYS.updatedBy]: input.actorName,
  };
  if (input.status !== undefined) patch[PIPELINE_KEYS.status] = input.status;
  if (input.ownerId !== undefined) patch[PIPELINE_KEYS.ownerId] = input.ownerId;
  if (input.notes !== undefined) patch[PIPELINE_KEYS.notes] = input.notes;

  // Merge into custom_fields so template custom fields are left alone.
  const [updated] = await db
    .update(tenders)
    .set({
      customFields: sql`coalesce(${tenders.customFields}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(eq(tenders.id, input.tenderId), eq(tenders.orgId, input.orgId)))
    .returning({ customFields: tenders.customFields });

  return updated ? readPipeline(updated.customFields) : null;
}
