import Image from "next/image";
import { getManagerInitials, type BusinessMemberRole } from "@/domain/business";
import { cn } from "@/lib/utils";

export type ManagerAvatarSize = "xs" | "md" | "lg";

const SIZE_STYLES: Record<ManagerAvatarSize, { px: number; box: string; text: string }> = {
  xs: { px: 28, box: "h-7 w-7", text: "text-label-sm" },
  md: { px: 48, box: "h-12 w-12", text: "text-title-md" },
  lg: { px: 56, box: "h-14 w-14", text: "text-xl font-bold" },
};

export interface ManagerAvatarProps {
  name: string;
  avatarUrl: string | null;
  size?: ManagerAvatarSize;
  imageTestId?: string;
  fallbackTestId?: string;
  className?: string;
}

/**
 * Shared decorative avatar for a signed-in manager: renders their private profile photo (served
 * from `/manage/avatars/<path>`, `unoptimized` so cookies aren't dropped by `/_next/image`) or
 * code-point-safe initials when no photo is set (#369).
 */
export function ManagerAvatar({
  name,
  avatarUrl,
  size = "md",
  imageTestId,
  fallbackTestId,
  className,
}: ManagerAvatarProps) {
  const { px, box, text } = SIZE_STYLES[size];

  if (avatarUrl) {
    return (
      <Image
        src={avatarUrl}
        alt=""
        width={px}
        height={px}
        sizes={`${px}px`}
        unoptimized
        data-testid={imageTestId}
        className={cn("border-border shrink-0 rounded-full border object-cover", box, className)}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      data-testid={fallbackTestId}
      className={cn(
        "bg-primary-soft text-primary-soft-foreground flex shrink-0 items-center justify-center rounded-full",
        box,
        text,
        className,
      )}
    >
      {getManagerInitials(name)}
    </span>
  );
}

export interface ManagerRoleLabels {
  roleOwner: string;
  roleManager: string;
  roleStaff: string;
}

/** Resolves the localized display badge text for a `BusinessMemberRole`. */
export function managerRoleLabel(role: BusinessMemberRole, labels: ManagerRoleLabels): string {
  switch (role) {
    case "owner":
      return labels.roleOwner;
    case "staff":
      return labels.roleStaff;
    case "manager":
      return labels.roleManager;
  }
}
