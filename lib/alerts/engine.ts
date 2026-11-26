import { isTechnicalMessage, logServerError } from "@/lib/api/friendly-error";
import {
  getAlertUsers,
  getClosingSoonAlerts,
  getHighMatchAlerts,
  getLiveTenderAlerts,
  getNewListingAlerts,
  logAlertDeliveries,
  logDigestResult,
  type AlertUser,
} from "@/lib/alerts/queries";
import { getEmailConfig } from "@/lib/email/config";
import { getEmailOrgPresentation } from "@/lib/email/presentation";
import { buildDigestEmail, buildTestEmail } from "@/lib/email/templates";
import { getEmailConnectionStatus, sendEmail } from "@/lib/email/transport";
import { listActiveOrganizations } from "@/lib/tenant/org";

export type UserDigestResult = {
  userId: number;
  email: string;
  orgId: number;
  status: "sent" | "skipped" | "failed";
  closingCount: number;
  highMatchCount: number;
  newCount: number;
  error?: string;
};

export type BulkDigestResult = {
  ok: boolean;
  configured: boolean;
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  results: UserDigestResult[];
};

async function sendUserDigest(
  user: AlertUser,
  options: {
    afterSync?: boolean;
    manual?: boolean;
    resend?: boolean;
    orgPresentation?: Awaited<ReturnType<typeof getEmailOrgPresentation>>;
  } = {},
): Promise<UserDigestResult> {
  const config = getEmailConfig();
  if (!config) {
    return {
      userId: user.id,
      email: user.email,
      orgId: user.orgId,
      status: "skipped",
      closingCount: 0,
      highMatchCount: 0,
      newCount: 0,
      error: "Gmail not configured",
    };
  }

  if (options.afterSync && !user.notificationPrefs.afterSync) {
    await logDigestResult({
      orgId: user.orgId,
      userId: user.id,
      status: "skipped",
      closingCount: 0,
      highMatchCount: 0,
      errorMessage: "After-sync alerts disabled",
    });
    return {
      userId: user.id,
      email: user.email,
      orgId: user.orgId,
      status: "skipped",
      closingCount: 0,
      highMatchCount: 0,
      newCount: 0,
    };
  }

  try {
    const includeAlreadySent = options.resend === true;
    const liveTenders = options.resend
      ? await getLiveTenderAlerts(user)
      : [];
    const [closingSoon, highMatch, newListings] = options.resend
      ? await Promise.all([
          getClosingSoonAlerts(user, { includeAlreadySent: true }),
          getHighMatchAlerts(user, { includeAlreadySent: true }),
          Promise.resolve([] as Awaited<ReturnType<typeof getNewListingAlerts>>),
        ])
      : await Promise.all([
          getClosingSoonAlerts(user, { includeAlreadySent }),
          getHighMatchAlerts(user, {
            ...(options.afterSync ? { sinceHours: 24 } : {}),
            includeAlreadySent,
          }),
          options.afterSync || options.manual
            ? getNewListingAlerts(user, { sinceHours: 24, includeAlreadySent })
            : Promise.resolve([]),
        ]);

    if (
      liveTenders.length === 0 &&
      closingSoon.length === 0 &&
      highMatch.length === 0 &&
      newListings.length === 0
    ) {
      await logDigestResult({
        orgId: user.orgId,
        userId: user.id,
        status: "skipped",
        closingCount: 0,
        highMatchCount: 0,
      });
      return {
        userId: user.id,
        email: user.email,
        orgId: user.orgId,
        status: "skipped",
        closingCount: 0,
        highMatchCount: 0,
        newCount: 0,
      };
    }

    const coveredIds = new Set([
      ...closingSoon.map((row) => row.id),
      ...highMatch.map((row) => row.id),
    ]);
    const uniqueNew = newListings.filter((row) => !coveredIds.has(row.id));

    const orgPresentation =
      options.orgPresentation ?? (await getEmailOrgPresentation(user.orgId));

    const message = buildDigestEmail({
      recipientName: user.name,
      closingSoon,
      highMatch,
      newListings: options.resend ? [] : uniqueNew,
      liveTenders: options.resend ? liveTenders : [],
      closingSoonDays: user.notificationPrefs.closingSoonDays,
      highMatchThreshold: user.notificationPrefs.highMatchThreshold,
      appUrl: config.appUrl,
      org: orgPresentation,
    });

    await sendEmail({
      to: user.email,
      subject: message.subject,
      html: message.html,
      text: message.text,
      fromName: orgPresentation.emailHeaderLabel,
    });

    await Promise.all([
      logAlertDeliveries(
        user.id,
        "closing_soon",
        closingSoon.map((row) => row.id),
        user.orgId,
      ),
      logAlertDeliveries(
        user.id,
        "high_match",
        highMatch.map((row) => row.id),
        user.orgId,
      ),
      logAlertDeliveries(
        user.id,
        "new_listing",
        (options.resend ? liveTenders : uniqueNew).map((row) => row.id),
        user.orgId,
      ),
      logDigestResult({
        orgId: user.orgId,
        userId: user.id,
        status: "success",
        closingCount: closingSoon.length,
        highMatchCount: highMatch.length + uniqueNew.length,
      }),
    ]);

    return {
      userId: user.id,
      email: user.email,
      orgId: user.orgId,
      status: "sent",
      closingCount: closingSoon.length,
      highMatchCount: highMatch.length,
      newCount: options.resend ? liveTenders.length : uniqueNew.length,
    };
  } catch (error) {
    logServerError(`alerts.digest:user${user.id}`, error);
    const message = digestFailureMessage(error);
    await logDigestResult({
      orgId: user.orgId,
      userId: user.id,
      status: "failed",
      closingCount: 0,
      highMatchCount: 0,
      errorMessage: message,
    });
    return {
      userId: user.id,
      email: user.email,
      orgId: user.orgId,
      status: "failed",
      closingCount: 0,
      highMatchCount: 0,
      newCount: 0,
      error: message,
    };
  }
}

export async function processAllAlertDigests(
  options: {
    afterSync?: boolean;
    manual?: boolean;
    resend?: boolean;
    orgId?: number;
  } = {},
): Promise<BulkDigestResult> {
  const config = getEmailConfig();
  if (!config) {
    return {
      ok: false,
      configured: false,
      processed: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
      results: [],
    };
  }

  const orgs =
    options.orgId != null
      ? [{ id: options.orgId }]
      : await listActiveOrganizations();

  const results: UserDigestResult[] = [];

  for (const org of orgs) {
    const orgPresentation = await getEmailOrgPresentation(org.id);
    const users = await getAlertUsers(org.id);
    for (const user of users) {
      results.push(
        await sendUserDigest(user, { ...options, orgPresentation }),
      );
    }
  }

  return {
    ok: results.every((result) => result.status !== "failed"),
    configured: true,
    processed: results.length,
    sent: results.filter((result) => result.status === "sent").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    failed: results.filter((result) => result.status === "failed").length,
    results,
  };
}

export async function sendTestAlertEmail(input: {
  email: string;
  name: string;
  orgId?: number;
}) {
  const config = getEmailConfig();
  if (!config) {
    throw new Error("Gmail is not configured");
  }

  const connection = await getEmailConnectionStatus();
  if (!connection.connected) {
    throw new Error(
      connection.error ??
        "Could not connect to Gmail. Check GMAIL_USER and GMAIL_APP_PASSWORD.",
    );
  }

  const orgPresentation = input.orgId
    ? await getEmailOrgPresentation(input.orgId)
    : undefined;
  const message = buildTestEmail(input.name, config.appUrl, orgPresentation);
  await sendEmail({
    to: input.email,
    subject: message.subject,
    html: message.html,
    text: message.text,
    fromName: orgPresentation?.emailHeaderLabel,
  });
}

export async function triggerPostSyncAlerts(
  orgId?: number,
): Promise<BulkDigestResult> {
  return processAllAlertDigests({ afterSync: true, orgId });
}

export async function triggerManualAlertSend(
  orgId: number,
  options: { resend?: boolean } = {},
): Promise<BulkDigestResult> {
  return processAllAlertDigests({
    manual: true,
    orgId,
    resend: options.resend === true,
  });
}

/** Readable reason for a failed digest; SMTP/runtime detail stays in the log. */
function digestFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  if (/invalid login|auth|535|534/i.test(raw)) {
    return "The mail account rejected the login. Check the sending email settings.";
  }
  if (/daily (user )?sending quota|limit exceeded|550 5\.4\.5|421/i.test(raw)) {
    return "The mail account hit its sending limit. Emails will resume once it resets.";
  }
  if (/recipient|mailbox|550|553|address/i.test(raw)) {
    return "This recipient's address was rejected by their mail server.";
  }
  if (!raw || isTechnicalMessage(raw)) {
    return "The email couldn't be sent. We'll try again on the next digest.";
  }
  return raw;
}
