import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/lib/api/errors";
import { requireSettingsManage } from "@/lib/auth/settings-access";
import { requireSessionUser } from "@/lib/auth/session";
import {
  isStarterPackId,
  STARTER_PACKS,
  starterPackSummaries,
} from "@/lib/catalog/starter-packs";
import { getDb } from "@/lib/db";
import { serviceLines } from "@/lib/db/schema";
import { addStarterPacksToOrg } from "@/lib/templates/apply";
import { reconcileTenderRelevance } from "@/lib/tenders/lifecycle";

async function activeSlugs(orgId: number): Promise<Set<string>> {
  const db = getDb();
  if (!db) return new Set();
  const rows = await db
    .select({ slug: serviceLines.slug })
    .from(serviceLines)
    .where(and(eq(serviceLines.orgId, orgId), isNull(serviceLines.archivedAt)));
  return new Set(rows.map((row) => row.slug));
}

export async function GET() {
  try {
    const user = await requireSessionUser();
    await requireSettingsManage(user.id, user.role);
    const slugs = await activeSlugs(user.orgId);

    const packs = starterPackSummaries().map((summary) => {
      const pack = STARTER_PACKS.find((item) => item.id === summary.id)!;
      const present = pack.serviceLines.filter((line) =>
        slugs.has(line.slug),
      ).length;
      return { ...summary, presentCount: present };
    });

    return NextResponse.json({ packs, activeLineCount: slugs.size });
  } catch (error) {
    return handleApiError(error, "Couldn't load starter packs");
  }
}

const postSchema = z.object({
  packIds: z
    .array(z.string().refine(isStarterPackId, "Unknown starter pack"))
    .min(1, "Pick at least one pack"),
});

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    await requireSettingsManage(user.id, user.role);
    const { packIds } = postSchema.parse(await request.json());

    const result = await addStarterPacksToOrg({
      orgId: user.orgId,
      packIds,
      createdById: user.id,
    });
    // Stored notices are re-scored against the new lines straight away.
    const rescored = await reconcileTenderRelevance(user.orgId);

    return NextResponse.json({ ...result, rescored });
  } catch (error) {
    return handleApiError(error, "Couldn't add those service lines");
  }
}
