"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Mail, RefreshCw, Send, Trash2, UserPlus } from "lucide-react";
import type { BusinessMember, BusinessMemberRole, ManageableMemberRole } from "@/domain/business";
import { formatDate } from "@/domain/formatting";
import { interpolate, type SettingsDictionary } from "@/domain/i18n";
import {
  canInviteRole,
  getInvitationStatus,
  INVITATION,
  invitationEmailSchema,
  normalizeInvitationEmail,
  type BusinessInvitation,
  type InvitableMemberRole,
} from "@/domain/invitations";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { ManagerAvatar } from "@/components/manager-avatar";
import { useManagerLocale } from "@/components/i18n";
import { useBusinessTimeZone } from "@/components/time/business-timezone";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  NativeSelect,
  SegmentedControl,
  useToastOptional,
} from "@/components/ui";
import {
  changeMemberRoleAction,
  createInvitationAction,
  removeMemberAction,
  reshareInvitationAction,
  revokeInvitationAction,
  sendInvitationEmailAction,
  type IssuedInvitationData,
} from "../team-actions";
import type { TeamPageData } from "../team-data";
import { SettingsSubpageHeader } from "./settings-subpage-header";
import { TeamSharePanel, type ShareEmailStatus } from "./team-share-panel";

export interface TeamSettingsProps {
  data: TeamPageData;
  dict: SettingsDictionary;
  /** Optional reference timestamp (ISO) for deterministic expiry badges during SSR hydration. */
  renderedAt?: string;
}

function resolveMemberDisplayName(
  member: BusinessMember,
  currentUserId: string,
  currentUserName: string,
  fallbackName: string,
): string {
  const custom = member.displayName?.trim();
  if (custom) return custom;
  if (member.userId === currentUserId && currentUserName.trim()) {
    return currentUserName.trim();
  }
  return fallbackName;
}

function roleLabelFor(role: BusinessMemberRole, t: SettingsDictionary["team"]): string {
  switch (role) {
    case "owner":
      return t.roleOwnerOption;
    case "manager":
      return t.roleManagerOption;
    case "staff":
      return t.roleStaffOption;
  }
}

/**
 * Settings > Team screen (#522): members directory, pending invitations, shareable invite form,
 * opt-in email delivery, and owner-only role changes & member removals.
 */
export function TeamSettings({ data, dict, renderedAt }: TeamSettingsProps) {
  const { locale, dict: managerDict } = useManagerLocale();
  const timeZone = useBusinessTimeZone();
  const toast = useToastOptional();
  const t = dict.team;
  const common = managerDict.common;

  const isOwner = data.currentUserRole === "owner";
  const referenceDate = renderedAt ? new Date(renderedAt) : new Date();

  const inviteEmailRef = useRef<HTMLInputElement>(null);
  const invitationsHeadingRef = useRef<HTMLHeadingElement>(null);
  const membersHeadingRef = useRef<HTMLHeadingElement>(null);

  const [members, setMembers] = useState<readonly BusinessMember[]>(data.members);
  const [invitations, setInvitations] = useState<readonly BusinessInvitation[]>(
    data.pendingInvitations,
  );

  // Invite form state
  const defaultInviteRole: InvitableMemberRole = data.canInviteRoles.includes("staff")
    ? "staff"
    : (data.canInviteRoles[0] ?? "staff");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InvitableMemberRole>(defaultInviteRole);
  const [inviteFieldError, setInviteFieldError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [creatingInvite, setCreatingInvite] = useState(false);

  // Share panel state
  const [issuedInvite, setIssuedInvite] = useState<IssuedInvitationData | null>(null);
  const [shareOrigin, setShareOrigin] = useState<"create" | "reshare" | "email">("create");
  const [shareFocusSeq, setShareFocusSeq] = useState(0);
  const [emailStatus, setEmailStatus] = useState<ShareEmailStatus>(null);
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);

  // Invitation row dialogs & feedback
  const [invitationError, setInvitationError] = useState<string | null>(null);
  const [reshareTarget, setReshareTarget] = useState<BusinessInvitation | null>(null);
  const [resharing, setResharing] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<BusinessInvitation | null>(null);
  const [revoking, setRevoking] = useState(false);

  // Member row state
  const [memberError, setMemberError] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<BusinessMember | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  const [postDialogFocus, setPostDialogFocus] = useState<{
    readonly target: "invitations" | "members";
    readonly seq: number;
  } | null>(null);

  // Delay briefly so Radix ConfirmDialog finishes closing before moving focus off unmounted rows.
  useEffect(() => {
    if (!postDialogFocus) return;
    const timer = setTimeout(() => {
      const element =
        postDialogFocus.target === "invitations"
          ? invitationsHeadingRef.current
          : membersHeadingRef.current;
      element?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [postDialogFocus]);

  const upsertInvitationFromIssued = (
    issued: IssuedInvitationData,
    markLastSent: boolean,
  ): void => {
    const normalizedEmail = normalizeInvitationEmail(issued.email);
    const nowIso = new Date().toISOString();
    setInvitations((prev) => {
      const existing = prev.find((item) => item.id === issued.invitationId);
      if (existing) {
        return prev.map((item) =>
          item.id === issued.invitationId
            ? {
                ...item,
                email: normalizedEmail,
                role: issued.role,
                expiresAt: issued.expiresAt,
                lastSentBy: data.currentUserId,
                lastSentAt: nowIso,
              }
            : item,
        );
      }
      const created: BusinessInvitation = {
        id: issued.invitationId,
        businessId: data.businessId,
        email: normalizedEmail,
        role: issued.role,
        invitedBy: data.currentUserId,
        lastSentBy: markLastSent ? data.currentUserId : null,
        lastSentAt: markLastSent ? nowIso : null,
        createdAt: nowIso,
        expiresAt: issued.expiresAt,
        acceptedAt: null,
        acceptedBy: null,
        revokedAt: null,
      };
      return [created, ...prev];
    });
  };

  const handleCreateInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingInvite) return;

    const parsedEmail = invitationEmailSchema.safeParse(inviteEmail);
    if (!parsedEmail.success) {
      setInviteFieldError(t.inviteEmailError);
      return;
    }

    setInviteFieldError(null);
    setInviteError(null);
    setCreatingInvite(true);
    try {
      const res = await createInvitationAction({
        email: parsedEmail.data,
        role: inviteRole,
        locale,
      });
      if (res.ok) {
        upsertInvitationFromIssued(res.data, false);
        setIssuedInvite(res.data);
        setShareOrigin("create");
        setShareFocusSeq((n) => n + 1);
        setEmailStatus(null);
        setInviteEmail("");
      } else {
        const message = actionErrorMessage(res, locale);
        setInviteError(message);
        toast?.showError(message);
      }
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleConfirmReshare = async () => {
    if (!reshareTarget || resharing) return;
    setResharing(true);
    setInvitationError(null);
    try {
      const res = await reshareInvitationAction({
        invitationId: reshareTarget.id,
        locale,
      });
      if (res.ok) {
        upsertInvitationFromIssued(res.data, true);
        setIssuedInvite(res.data);
        setShareOrigin("reshare");
        setShareFocusSeq((n) => n + 1);
        setEmailStatus(null);
      } else {
        const message = actionErrorMessage(res, locale);
        setInvitationError(message);
        toast?.showError(message);
      }
      setReshareTarget(null);
    } finally {
      setResharing(false);
    }
  };

  const handleSendEmail = async (invitation: {
    readonly invitationId: string;
    readonly email: string;
    readonly role: InvitableMemberRole;
  }) => {
    if (sendingEmailId !== null) return;
    setSendingEmailId(invitation.invitationId);
    setInvitationError(null);
    try {
      const res = await sendInvitationEmailAction({
        invitationId: invitation.invitationId,
        locale,
      });
      if (res.ok) {
        upsertInvitationFromIssued(res.data, true);
        setIssuedInvite(res.data);
        setShareOrigin("email");
        setEmailStatus({ state: "sent", email: res.data.email });
        toast?.showToast(interpolate(t.emailSentNotice, { email: res.data.email }));
      } else if ("link" in res && "share" in res) {
        const freshIssued: IssuedInvitationData = {
          invitationId: invitation.invitationId,
          email: invitation.email,
          role: invitation.role,
          expiresAt: res.expiresAt,
          link: res.link,
          share: res.share,
        };
        const message = actionErrorMessage(res, locale);
        upsertInvitationFromIssued(freshIssued, true);
        setIssuedInvite(freshIssued);
        setShareOrigin("email");
        setEmailStatus({ state: "error", message, hasFreshLink: true });
        toast?.showError(message);
      } else {
        const message = actionErrorMessage(res, locale);
        if (issuedInvite?.invitationId === invitation.invitationId) {
          setEmailStatus({ state: "error", message, hasFreshLink: false });
        } else {
          setInvitationError(message);
        }
        toast?.showError(message);
      }
    } finally {
      setSendingEmailId(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    setInvitationError(null);
    try {
      const res = await revokeInvitationAction({ invitationId: revokeTarget.id });
      if (res.ok) {
        setInvitations((prev) => prev.filter((item) => item.id !== res.data.invitationId));
        if (issuedInvite?.invitationId === res.data.invitationId) {
          setIssuedInvite(null);
          setEmailStatus(null);
        }
        setPostDialogFocus((prev) => ({ target: "invitations", seq: (prev?.seq ?? 0) + 1 }));
        toast?.showToast(t.revokeSuccess);
      } else {
        const message = actionErrorMessage(res, locale);
        setInvitationError(message);
        toast?.showError(message);
      }
      setRevokeTarget(null);
    } finally {
      setRevoking(false);
    }
  };

  const handleChangeRole = async (member: BusinessMember, nextRole: ManageableMemberRole) => {
    if (!isOwner || busyMemberId !== null || member.role === nextRole) return;
    setBusyMemberId(member.id);
    setMemberError(null);
    try {
      const res = await changeMemberRoleAction({ memberId: member.id, role: nextRole });
      if (res.ok) {
        setMembers((prev) =>
          prev.map((item) =>
            item.id === res.data.memberId ? { ...item, role: res.data.role } : item,
          ),
        );
        const name = resolveMemberDisplayName(
          member,
          data.currentUserId,
          data.currentUserName,
          t.unnamedMember,
        );
        toast?.showToast(
          interpolate(t.roleUpdated, {
            name,
            role: roleLabelFor(res.data.role, t),
          }),
        );
      } else {
        const message = actionErrorMessage(res, locale);
        setMemberError(message);
        toast?.showError(message);
      }
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!removeTarget || removingMember) return;
    setRemovingMember(true);
    setMemberError(null);
    try {
      const res = await removeMemberAction({ memberUserId: removeTarget.userId });
      if (res.ok) {
        const name = resolveMemberDisplayName(
          removeTarget,
          data.currentUserId,
          data.currentUserName,
          t.unnamedMember,
        );
        setMembers((prev) => prev.filter((item) => item.userId !== res.data.memberUserId));
        setPostDialogFocus((prev) => ({ target: "members", seq: (prev?.seq ?? 0) + 1 }));
        toast?.showToast(interpolate(t.removeSuccess, { name }));
      } else {
        const message = actionErrorMessage(res, locale);
        setMemberError(message);
        toast?.showError(message);
      }
      setRemoveTarget(null);
    } finally {
      setRemovingMember(false);
    }
  };

  const removeTargetName = removeTarget
    ? resolveMemberDisplayName(
        removeTarget,
        data.currentUserId,
        data.currentUserName,
        t.unnamedMember,
      )
    : "";

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="team-settings">
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(common.backTo, { destination: dict.title })}
        title={t.title}
        description={t.description}
      />

      {/* 1. Invite form */}
      <section
        aria-labelledby="team-invite-heading"
        data-testid="team-invite-section"
        className="border-border bg-card mb-6 rounded-2xl border p-4 shadow-2xs"
      >
        <h2 id="team-invite-heading" className="text-title-sm text-foreground">
          {t.inviteSectionTitle}
        </h2>
        <p className="text-body-sm text-muted-foreground mt-1 mb-4">{t.inviteSectionHint}</p>

        <form
          onSubmit={handleCreateInvite}
          noValidate
          className="space-y-3"
          data-testid="team-invite-form"
        >
          <Field
            label={t.inviteEmailLabel}
            error={inviteFieldError}
            required
            data-testid="team-invite-email-field"
          >
            <Input
              ref={inviteEmailRef}
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={INVITATION.EMAIL_MAX_LENGTH}
              value={inviteEmail}
              placeholder={t.inviteEmailPlaceholder}
              disabled={creatingInvite}
              onChange={(event) => {
                setInviteEmail(event.currentTarget.value);
                if (inviteFieldError) setInviteFieldError(null);
                if (inviteError) setInviteError(null);
              }}
              data-testid="team-invite-email"
            />
          </Field>

          <Field
            label={t.inviteRoleLabel}
            hint={data.canInviteRoles.length === 1 ? t.inviteRoleManagerHint : undefined}
            data-testid="team-invite-role-field"
          >
            <NativeSelect
              value={inviteRole}
              disabled={creatingInvite}
              onChange={(event) => setInviteRole(event.currentTarget.value as InvitableMemberRole)}
              data-testid="team-invite-role"
            >
              {data.canInviteRoles.map((roleOption) => (
                <option key={roleOption} value={roleOption}>
                  {roleLabelFor(roleOption, t)}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {inviteError && (
            <Alert tone="error" data-testid="team-invite-error">
              {inviteError}
            </Alert>
          )}

          <Button
            type="submit"
            loading={creatingInvite}
            disabled={creatingInvite}
            data-testid="team-invite-submit"
            className="w-full touch-manipulation gap-2"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{creatingInvite ? t.creatingInviteButton : t.createInviteButton}</span>
          </Button>
        </form>
      </section>

      {/* 2. Share panel (created / reshared / emailed invitation) */}
      {issuedInvite && (
        <TeamSharePanel
          issued={issuedInvite}
          origin={shareOrigin}
          focusTrigger={shareFocusSeq}
          emailEnabled={data.emailEnabled}
          emailResult={emailStatus}
          sendingEmail={sendingEmailId === issuedInvite.invitationId}
          onSendEmail={() =>
            handleSendEmail({
              invitationId: issuedInvite.invitationId,
              email: issuedInvite.email,
              role: issuedInvite.role,
            })
          }
          onClose={() => {
            setIssuedInvite(null);
            setEmailStatus(null);
            inviteEmailRef.current?.focus();
          }}
          locale={locale}
          timeZone={timeZone}
          dict={t}
          roleLabel={roleLabelFor(issuedInvite.role, t)}
          closeLabel={common.close}
        />
      )}

      {/* 3. Pending invitations */}
      <section aria-labelledby="team-invitations-heading" className="mb-6">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h2
            ref={invitationsHeadingRef}
            id="team-invitations-heading"
            tabIndex={-1}
            className="text-label-sm text-muted-foreground tracking-wider uppercase focus:outline-none"
          >
            {t.pendingInvitationsHeading}
          </h2>
          <span
            data-testid="team-invitations-count"
            className="text-label-sm text-muted-foreground tabular-nums"
          >
            {invitations.length}
          </span>
        </div>

        {invitationError && (
          <Alert tone="error" data-testid="team-invitations-error" className="mb-3">
            {invitationError}
          </Alert>
        )}

        {invitations.length === 0 ? (
          <div
            data-testid="team-invitations-empty"
            className="border-border bg-card text-body-sm text-muted-foreground flex items-center gap-3 rounded-2xl border p-4 shadow-2xs"
          >
            <Mail className="text-muted-foreground h-5 w-5 shrink-0" aria-hidden="true" />
            <p>{t.pendingInvitationsEmpty}</p>
          </div>
        ) : (
          <ul
            data-testid="team-invitations-list"
            className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border shadow-2xs"
          >
            {invitations.map((inv) => {
              const expired = getInvitationStatus(inv, referenceDate) === "expired";
              const expiryDate = formatDate(inv.expiresAt, timeZone, locale, "medium");
              const lastSentText = inv.lastSentAt
                ? interpolate(t.invitationLastSent, {
                    date: formatDate(inv.lastSentAt, timeZone, locale, "medium"),
                  })
                : t.invitationNotSentYet;
              const canManageInvitation = canInviteRole(data.currentUserRole, inv.role);
              const isSendingThis = sendingEmailId === inv.id;
              const invitationBusy = resharing || revoking || sendingEmailId !== null;

              return (
                <li key={inv.id} data-testid={`invitation-row-${inv.id}`} className="space-y-3 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid={`invitation-email-${inv.id}`}
                        className="text-label-md text-foreground min-w-0 wrap-anywhere"
                      >
                        {inv.email}
                      </span>
                      <Badge
                        variant={inv.role === "manager" ? "secondary" : "outline"}
                        data-testid={`invitation-role-${inv.id}`}
                      >
                        {roleLabelFor(inv.role, t)}
                      </Badge>
                      {expired && (
                        <Badge variant="warning" data-testid={`invitation-expired-${inv.id}`}>
                          {t.invitationExpiredBadge}
                        </Badge>
                      )}
                    </div>

                    <div className="text-body-sm text-muted-foreground space-y-0.5 tabular-nums">
                      <p data-testid={`invitation-expiry-${inv.id}`}>
                        {interpolate(expired ? t.invitationExpiredOn : t.invitationExpiresOn, {
                          date: expiryDate,
                        })}
                      </p>
                      <p data-testid={`invitation-last-sent-${inv.id}`}>{lastSentText}</p>
                    </div>
                  </div>

                  {canManageInvitation ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-disabled={invitationBusy || undefined}
                        onClick={() => {
                          if (invitationBusy) return;
                          setInvitationError(null);
                          setReshareTarget(inv);
                        }}
                        aria-label={interpolate(t.reshareAria, { email: inv.email })}
                        data-testid={`invitation-reshare-${inv.id}`}
                        className="touch-manipulation gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.reshareButton}</span>
                      </Button>

                      {data.emailEnabled && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-disabled={invitationBusy || undefined}
                          onClick={() => {
                            if (invitationBusy) return;
                            handleSendEmail({
                              invitationId: inv.id,
                              email: inv.email,
                              role: inv.role,
                            });
                          }}
                          aria-label={interpolate(t.sendEmailRowAria, { email: inv.email })}
                          data-testid={`invitation-send-email-${inv.id}`}
                          className="touch-manipulation gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                        >
                          {isSendingThis ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                          ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isSendingThis ? t.sendingEmailButton : t.sendEmailRowButton}</span>
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-disabled={invitationBusy || undefined}
                        onClick={() => {
                          if (invitationBusy) return;
                          setInvitationError(null);
                          setRevokeTarget(inv);
                        }}
                        aria-label={interpolate(t.revokeAria, { email: inv.email })}
                        data-testid={`invitation-revoke-${inv.id}`}
                        className="border-destructive/30 text-destructive hover:bg-destructive/10 active:bg-destructive/20 touch-manipulation gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.revokeButton}</span>
                      </Button>
                    </div>
                  ) : (
                    <p
                      className="text-label-sm text-muted-foreground"
                      data-testid={`invitation-owner-only-${inv.id}`}
                    >
                      {t.invitationOwnerOnly}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 4. Team members */}
      <section aria-labelledby="team-members-heading">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h2
            ref={membersHeadingRef}
            id="team-members-heading"
            tabIndex={-1}
            className="text-label-sm text-muted-foreground tracking-wider uppercase focus:outline-none"
          >
            {t.membersHeading}
          </h2>
          <span
            data-testid="team-members-count"
            className="text-label-sm text-muted-foreground tabular-nums"
          >
            {members.length}
          </span>
        </div>

        {memberError && (
          <Alert tone="error" data-testid="team-members-error" className="mb-3">
            {memberError}
          </Alert>
        )}

        <ul
          data-testid="team-members-list"
          className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border shadow-2xs"
        >
          {members.map((member) => {
            const displayName = resolveMemberDisplayName(
              member,
              data.currentUserId,
              data.currentUserName,
              t.unnamedMember,
            );
            const avatarUrl = data.memberAvatarUrls[member.id] ?? null;
            const isSelf = member.userId === data.currentUserId;
            const showOwnerControls = isOwner && member.role !== "owner" && !isSelf;
            const isMemberBusy = busyMemberId === member.id || removingMember;

            return (
              <li key={member.id} data-testid={`member-row-${member.id}`} className="space-y-3 p-4">
                <div className="flex items-center gap-3">
                  <ManagerAvatar
                    name={displayName}
                    avatarUrl={avatarUrl}
                    size="md"
                    imageTestId={`member-avatar-image-${member.id}`}
                    fallbackTestId={`member-avatar-fallback-${member.id}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid={`member-name-${member.id}`}
                        className="text-label-md text-foreground min-w-0 wrap-anywhere"
                      >
                        {displayName}
                      </span>
                      {isSelf && (
                        <Badge variant="info" data-testid={`member-you-${member.id}`}>
                          {t.youBadge}
                        </Badge>
                      )}
                      <Badge
                        variant={
                          member.role === "owner"
                            ? "default"
                            : member.role === "manager"
                              ? "secondary"
                              : "outline"
                        }
                        data-testid={`member-role-badge-${member.id}`}
                      >
                        {roleLabelFor(member.role, t)}
                      </Badge>
                    </div>
                  </div>
                </div>

                {showOwnerControls && (
                  <div
                    className="flex flex-wrap items-center gap-2"
                    data-testid={`member-controls-${member.id}`}
                  >
                    <SegmentedControl<ManageableMemberRole>
                      aria-label={interpolate(t.memberRoleLabel, { name: displayName })}
                      value={member.role as ManageableMemberRole}
                      onValueChange={(nextRole) => handleChangeRole(member, nextRole)}
                      disabled={isMemberBusy}
                      data-testid={`member-role-control-${member.id}`}
                      className="min-w-44 flex-1"
                      options={[
                        {
                          value: "manager",
                          label: t.roleManagerOption,
                          "data-testid": `member-role-manager-${member.id}`,
                        },
                        {
                          value: "staff",
                          label: t.roleStaffOption,
                          "data-testid": `member-role-staff-${member.id}`,
                        },
                      ]}
                    />

                    <Button
                      type="button"
                      variant="outline"
                      disabled={isMemberBusy}
                      onClick={() => {
                        setMemberError(null);
                        setRemoveTarget(member);
                      }}
                      aria-label={interpolate(t.removeAria, { name: displayName })}
                      data-testid={`member-remove-${member.id}`}
                      className="border-destructive/30 text-destructive hover:bg-destructive/10 active:bg-destructive/20 min-h-11 shrink-0 touch-manipulation gap-1.5"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>{t.removeButton}</span>
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Re-share confirmation (warns that old link stops working) */}
      <ConfirmDialog
        open={reshareTarget !== null}
        onOpenChange={(open) => {
          if (!open && !resharing) setReshareTarget(null);
        }}
        loading={resharing}
        title={interpolate(t.reshareConfirmTitle, { email: reshareTarget?.email ?? "" })}
        description={t.reshareConfirmDescription}
        cancelLabel={common.cancel}
        confirmLabel={t.reshareConfirmAction}
        onConfirm={handleConfirmReshare}
        data-testid="team-reshare-dialog"
      />

      {/* Revoke confirmation */}
      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeTarget(null);
        }}
        destructive
        loading={revoking}
        title={interpolate(t.revokeConfirmTitle, { email: revokeTarget?.email ?? "" })}
        description={t.revokeConfirmDescription}
        cancelLabel={common.cancel}
        confirmLabel={t.revokeConfirmAction}
        onConfirm={handleConfirmRevoke}
        data-testid="team-revoke-dialog"
      />

      {/* Remove member confirmation */}
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removingMember) setRemoveTarget(null);
        }}
        destructive
        loading={removingMember}
        title={interpolate(t.removeConfirmTitle, { name: removeTargetName })}
        description={t.removeConfirmDescription}
        cancelLabel={common.cancel}
        confirmLabel={t.removeConfirmAction}
        onConfirm={handleConfirmRemoveMember}
        data-testid="team-remove-dialog"
      />
    </div>
  );
}
