import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logServerError } from "@/lib/api/friendly-error";
import {
  createPasswordResetToken,
  findActiveUserByEmail,
  PASSWORD_RESET_EXPIRY_MINUTES,
} from "@/lib/auth/password-reset";
import { getDb } from "@/lib/db";
import { orgMemberships, organizations } from "@/lib/db/schema";
import { buildPasswordResetEmail } from "@/lib/email/account-templates";
import { getTransactionalEmailConfig } from "@/lib/email/config";
import { getAccountEmailBrand } from "@/lib/email/presentation";
import { sendTransactionalEmail } from "@/lib/email/transport";
import { WORKSPACE_LOGIN_PARAM } from "@/lib/tenant/config";
import { isValidOrgSlug } from "@/lib/tenant/resolution";

const forgotPasswordSchema = z.object({
  email: z.string().email(),
  /** Workspace the person was signing in to, when known. */
  workspace: z.string().trim().toLowerCase().optional(),
});

const GENERIC_MESSAGE =
  "If an account exists for that email, we sent password reset instructions.";

/** The workspace to brand the email with: the one asked for, else the first. */
async function pickWorkspace(userId: number, requested?: string) {
  const db = getDb();
  if (!db) return null;
  const rows = await db
    .select({ id: organizations.id, slug: organizations.slug })
    .from(orgMemberships)
    .innerJoin(organizations, eq(organizations.id, orgMemberships.orgId))
    .where(
      and(eq(orgMemberships.userId, userId), eq(orgMemberships.isActive, true)),
    )
    .orderBy(asc(orgMemberships.createdAt));
  return rows.find((row) => row.slug === requested) ?? rows[0] ?? null;
}

export async function POST(request: Request) {
  try {
    const { email, workspace } = forgotPasswordSchema.parse(
      await request.json(),
    );
    const normalizedEmail = email.trim().toLowerCase();

    const user = await findActiveUserByEmail(normalizedEmail);
    if (user) {
      const config = getTransactionalEmailConfig();
      if (config) {
        const org = await pickWorkspace(
          user.id,
          workspace && isValidOrgSlug(workspace) ? workspace : undefined,
        );
        const { brand } = org
          ? await getAccountEmailBrand(org.id)
          : { brand: { label: "Tender Watch", orgName: "your organization" } };

        const rawToken = await createPasswordResetToken(user.id);
        const resetUrl = new URL("/login/reset-password", config.appUrl);
        resetUrl.searchParams.set("token", rawToken);
        if (org) resetUrl.searchParams.set(WORKSPACE_LOGIN_PARAM, org.slug);

        const message = buildPasswordResetEmail({
          recipientName: user.name,
          resetUrl: resetUrl.toString(),
          expiresMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
          brand,
        });

        try {
          await sendTransactionalEmail({
            to: user.email,
            ...message,
            fromName: brand.label,
          });
        } catch (error) {
          // Never reveal whether the account exists or email failed.
          logServerError("auth.forgot-password.send", error);
        }
      }
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Enter a valid email address" },
        { status: 400 },
      );
    }
    logServerError("auth.forgot-password", error);
    return NextResponse.json({ message: GENERIC_MESSAGE });
  }
}
