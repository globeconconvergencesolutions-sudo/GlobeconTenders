import { publicErrorMessage } from "@/lib/api/friendly-error";
import {
  buildDeactivatedEmail,
  buildRemovedEmail,
  buildWelcomeEmail,
} from "@/lib/email/account-templates";
import { getTransactionalEmailConfig } from "@/lib/email/config";
import { getAccountEmailBrand } from "@/lib/email/presentation";
import { buildOrgLoginUrl } from "@/lib/platform/login-url";
import { sendTransactionalEmail } from "@/lib/email/transport";
import type { UserRole } from "@/lib/db/schema";

export type EmailDeliveryResult = {
  sent: boolean;
  error?: string;
};

async function deliver(
  to: string,
  message: { subject: string; html: string; text: string },
  fromName?: string,
): Promise<EmailDeliveryResult> {
  const config = getTransactionalEmailConfig();
  if (!config) {
    return { sent: false, error: "Gmail is not configured" };
  }

  try {
    await sendTransactionalEmail({ to, ...message, fromName });
    return { sent: true };
  } catch (error) {
    return {
      sent: false,
      error: publicErrorMessage(error, "Email delivery failed"),
    };
  }
}

export async function sendWelcomeTeamEmail(input: {
  to: string;
  name: string;
  temporaryPassword: string;
  role: UserRole;
  invitedBy: string;
  orgId: number;
}): Promise<EmailDeliveryResult> {
  const config = getTransactionalEmailConfig();
  if (!config) return { sent: false, error: "Gmail is not configured" };

  const { brand, workspaceId } = await getAccountEmailBrand(input.orgId);
  // The link pre-fills the workspace ID so teammates land in the right org.
  const loginUrl = buildOrgLoginUrl(workspaceId);
  const message = buildWelcomeEmail({
    recipientName: input.name,
    email: input.to,
    temporaryPassword: input.temporaryPassword,
    role: input.role,
    invitedBy: input.invitedBy,
    loginUrl,
    workspaceId,
    brand,
  });

  return deliver(input.to, message, brand.label);
}

export async function sendDeactivatedTeamEmail(input: {
  to: string;
  name: string;
  actorName: string;
  orgId: number;
}): Promise<EmailDeliveryResult> {
  const config = getTransactionalEmailConfig();
  const { brand } = await getAccountEmailBrand(input.orgId);
  const message = buildDeactivatedEmail({
    recipientName: input.name,
    actorName: input.actorName,
    supportEmail: config?.user,
    brand,
  });
  return deliver(input.to, message, brand.label);
}

export async function sendRemovedTeamEmail(input: {
  to: string;
  name: string;
  actorName: string;
  orgId: number;
}): Promise<EmailDeliveryResult> {
  const { brand } = await getAccountEmailBrand(input.orgId);
  const message = buildRemovedEmail({
    recipientName: input.name,
    actorName: input.actorName,
    brand,
  });
  return deliver(input.to, message, brand.label);
}
