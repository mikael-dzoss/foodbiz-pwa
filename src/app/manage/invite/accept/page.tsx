import { Suspense, cache } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDictionary, interpolate, isSupportedLocale, type SupportedLocale } from "@/domain/i18n";
import { INVITE_TOKEN_COOKIE_NAME, invitationTokenSchema } from "@/domain/invitations";
import { previewInvitationByToken } from "@/features/auth/accept-invitation";
import { InviteAcceptSkeleton } from "@/features/auth/components/invite-accept-skeleton";
import { InviteAcceptView } from "@/features/auth/components/invite-accept-view";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export interface ManageInviteAcceptPageProps {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
  locale?: SupportedLocale;
}

const loadPreviewForRequest = cache(async (token: string) => {
  // Moving to the dynamic stage before evaluating expiry avoids Cache Components Date.now() errors.
  await connection();
  return previewInvitationByToken(token);
});

async function resolveLocale(props: ManageInviteAcceptPageProps): Promise<SupportedLocale> {
  const resolvedParams = props.searchParams ? await props.searchParams : {};
  const rawLocale =
    typeof resolvedParams.locale === "string" ? resolvedParams.locale : props.locale;
  return rawLocale && isSupportedLocale(rawLocale) ? rawLocale : await getManagerLocale();
}

export async function generateMetadata(props: ManageInviteAcceptPageProps = {}): Promise<Metadata> {
  const locale = await resolveLocale(props);
  const dict = getDictionary(locale);
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(INVITE_TOKEN_COOKIE_NAME)?.value;
  const parsed = invitationTokenSchema.safeParse(rawToken);
  const preview = parsed.success ? await loadPreviewForRequest(parsed.data) : null;

  return {
    title: preview
      ? interpolate(dict.auth.inviteAccept.pageHeading, { businessName: preview.businessName })
      : dict.login.pageHeading,
    robots: { index: false, follow: false },
  };
}

async function InviteAcceptContent(props: ManageInviteAcceptPageProps) {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(INVITE_TOKEN_COOKIE_NAME)?.value;
  if (!rawToken) {
    redirect("/manage/login");
  }

  const parsedToken = invitationTokenSchema.safeParse(rawToken);
  if (!parsedToken.success) {
    redirect("/manage/login?error=invitation_invalid");
  }

  const preview = await loadPreviewForRequest(parsedToken.data);
  if (!preview) {
    redirect("/manage/login?error=invitation_invalid");
  }

  const locale = await resolveLocale(props);
  return (
    <InviteAcceptView
      email={preview.email}
      role={preview.role}
      businessName={preview.businessName}
      locale={locale}
    />
  );
}

export default function ManageInviteAcceptPage(props: ManageInviteAcceptPageProps = {}) {
  return (
    <Suspense fallback={<InviteAcceptSkeleton />}>
      <InviteAcceptContent searchParams={props.searchParams} locale={props.locale} />
    </Suspense>
  );
}
