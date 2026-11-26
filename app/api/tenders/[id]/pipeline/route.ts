import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/lib/api/errors";
import { canSaveTenders } from "@/lib/auth/permissions";
import { requireSessionUser } from "@/lib/auth/session";
import {
  isPipelineStatus,
  PIPELINE_NOTES_MAX,
} from "@/lib/tenders/pipeline";
import { updateTenderPipeline } from "@/lib/tenders/pipeline-server";

const patchSchema = z
  .object({
    status: z
      .string()
      .nullable()
      .refine((value) => value === null || isPipelineStatus(value), "Unknown status")
      .optional(),
    ownerId: z.number().int().positive().nullable().optional(),
    notes: z.string().max(PIPELINE_NOTES_MAX).optional(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.ownerId !== undefined ||
      value.notes !== undefined,
    { message: "Nothing to update" },
  );

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireSessionUser();
    if (!canSaveTenders(user.role)) {
      return NextResponse.json(
        { error: "Your role can view the pipeline but not change it.", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const { id } = await context.params;
    const tenderId = Number(id);
    if (!Number.isInteger(tenderId) || tenderId <= 0) {
      return NextResponse.json({ error: "Tender not found" }, { status: 404 });
    }

    const payload = patchSchema.parse(await request.json());
    const pipeline = await updateTenderPipeline({
      orgId: user.orgId,
      tenderId,
      actorName: user.name,
      status:
        payload.status === undefined
          ? undefined
          : (payload.status as Parameters<typeof updateTenderPipeline>[0]["status"]),
      ownerId: payload.ownerId,
      notes: payload.notes?.trim(),
    });

    if (!pipeline) {
      return NextResponse.json({ error: "Tender not found" }, { status: 404 });
    }
    return NextResponse.json({ pipeline });
  } catch (error) {
    return handleApiError(error, "Couldn't update the pipeline");
  }
}
