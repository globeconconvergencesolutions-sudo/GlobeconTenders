import type { WorkspaceLexiconSettings } from "@/lib/db/schema";
import { resolveBranding, type ResolvedBranding } from "@/lib/branding/resolve";
import { resolveLexicon } from "@/lib/lexicon";
import { getWorkspaceSettings } from "@/lib/settings/workspace";

export type EmailOrgPresentation = ResolvedBranding & {
  lexicon: WorkspaceLexiconSettings;
  emailHeaderLabel: string;
};

export async function getEmailOrgPresentation(
  orgId: number,
): Promise<EmailOrgPresentation> {
  const settings = await getWorkspaceSettings(orgId);
  const lexicon = resolveLexicon(settings.lexicon);
  const branding = resolveBranding({
    organizationName: settings.organizationName,
    branding: settings.branding,
    lexicon,
  });

  return {
    ...branding,
    lexicon,
    emailHeaderLabel: `${branding.displayName} ${branding.productTagline}`,
  };
}

/** Brand + workspace id for account emails (welcome, reset, removal). */
export async function getAccountEmailBrand(orgId: number): Promise<{
  brand: import("@/lib/email/account-templates").AccountEmailBrand;
  workspaceId: string;
}> {
  const [{ getDb }, { organizations }, { eq }] = await Promise.all([
    import("@/lib/db"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
  ]);
  const presentation = await getEmailOrgPresentation(orgId);
  const db = getDb();
  const [org] = db
    ? await db
        .select({ slug: organizations.slug })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1)
    : [];

  return {
    brand: {
      label: presentation.emailHeaderLabel,
      orgName: presentation.displayName,
      accentColor: presentation.primaryColor,
    },
    workspaceId: org?.slug ?? "",
  };
}
