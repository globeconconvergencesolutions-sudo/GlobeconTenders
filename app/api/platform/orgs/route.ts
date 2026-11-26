import { publicErrorMessage } from "@/lib/api/friendly-error";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createOrganization,
  listOrganizationsForPlatform,
} from "@/lib/platform/orgs";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { isStarterPackId } from "@/lib/catalog/starter-packs";
import { sendWelcomeTeamEmail } from "@/lib/email/team-notifications";
import { buildOrgLoginUrl } from "@/lib/platform/login-url";

const createSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/),
  templateId: z.string().optional(),
  adminName: z.string().min(2).max(120),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(8).max(128),
  starterPackIds: z
    .array(z.string().refine(isStarterPackId, "Unknown starter pack"))
    .max(12)
    .optional(),
});

export async function GET() {
  try {
    await requirePlatformAdmin();
    const orgs = await listOrganizationsForPlatform();
    return NextResponse.json({
      organizations: orgs.map((org) => ({
        ...org,
        createdAt: org.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (error instanceof Error && error.message === "FORBIDDEN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Request failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const platformAdmin = await requirePlatformAdmin();
    const payload = createSchema.parse(await request.json());
    const result = await createOrganization(payload);

    // New admins get a branded welcome email with their workspace link and
    // temporary password. Existing users already know their password.
    let welcomeEmail: { sent: boolean; error?: string } | null = null;
    if (result.isNewUser) {
      welcomeEmail = await sendWelcomeTeamEmail({
        to: result.admin.email,
        name: result.admin.name,
        temporaryPassword: payload.adminPassword,
        role: "super_admin",
        invitedBy: platformAdmin.name,
        orgId: result.org.id,
      });
    }

    return NextResponse.json(
      {
        organization: result.org,
        admin: result.admin,
        loginUrl: buildOrgLoginUrl(result.org.slug),
        welcomeEmail,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: "Some details need fixing. Check the form and try again.",
          code: "VALIDATION_ERROR",
          details: error.flatten(),
        },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message === "SLUG_TAKEN") {
      return NextResponse.json({ error: "Organization slug already exists" }, { status: 409 });
    }
    if (error instanceof Error && error.message === "EMAIL_TAKEN") {
      return NextResponse.json({ error: "Admin email already registered" }, { status: 409 });
    }
    if (error instanceof Error && error.message === "INVALID_CREDENTIALS") {
      return NextResponse.json(
        {
          error:
            "That email is already registered. Use the correct existing password to create another workspace.",
        },
        { status: 401 },
      );
    }
    if (error instanceof Error && error.message === "INVALID_SLUG") {
      return NextResponse.json({ error: "Invalid organization slug" }, { status: 400 });
    }
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (error instanceof Error && error.message === "FORBIDDEN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Create failed") },
      { status: 500 },
    );
  }
}
