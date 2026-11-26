import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/lib/api/errors";
import { requireSettingsManage } from "@/lib/auth/settings-access";
import { requireSessionUser } from "@/lib/auth/session";
import {
  getWorkspaceSettings,
  updateWorkspaceRelevance,
} from "@/lib/settings/workspace";
import { reconcileTenderRelevance } from "@/lib/tenders/lifecycle";

const patchSchema = z
  .object({
    minMatchScore: z.number().int().min(0).max(100).optional(),
    requireTechSignal: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.minMatchScore !== undefined || value.requireTechSignal !== undefined,
    { message: "Nothing to update" },
  );

export async function GET() {
  try {
    const user = await requireSessionUser();
    await requireSettingsManage(user.id, user.role);
    const workspace = await getWorkspaceSettings(user.orgId);
    return NextResponse.json({ relevance: workspace.relevance });
  } catch (error) {
    return handleApiError(error, "Couldn't load matching rules");
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireSessionUser();
    await requireSettingsManage(user.id, user.role);

    const payload = patchSchema.parse(await request.json());
    const relevance = await updateWorkspaceRelevance(
      payload,
      user.id,
      user.orgId,
    );
    // Re-score stored notices so Live / Needs review reflect the new rules now,
    // not only after the next sync.
    const rescored = await reconcileTenderRelevance(user.orgId);

    return NextResponse.json({ relevance, rescored });
  } catch (error) {
    return handleApiError(error, "Couldn't save matching rules");
  }
}
