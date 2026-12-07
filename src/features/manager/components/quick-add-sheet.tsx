"use client";

import Link from "next/link";
import { ShoppingBag, Receipt, PackagePlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { isManagerOrOwnerRole } from "@/domain/auth";
import type { BusinessMemberRole } from "@/domain/business";
import type { QuickAddDictionary } from "@/domain/i18n";
import { useManagerLocale } from "@/components/i18n";

export interface QuickAddSheetProps {
  dict: QuickAddDictionary;
  /** Signed-in member role; staff members only see New order. */
  role?: BusinessMemberRole;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
}

export function QuickAddSheet({
  dict,
  role = "owner",
  isOpen,
  onOpenChange,
  trigger,
}: QuickAddSheetProps) {
  const { manager } = useManagerLocale().dict;
  const canManage = isManagerOrOwnerRole(role);
  const quickActions = [
    {
      title: dict.newOrder,
      href: "/manage/orders/new",
      icon: ShoppingBag,
      description: manager.quickAddDescriptions.order,
    },
    ...(canManage
      ? [
          {
            title: dict.newProduct,
            href: "/manage/products/new",
            icon: PackagePlus,
            description: manager.quickAddDescriptions.product,
          },
          {
            title: dict.newExpense,
            href: "/manage/expenses/new",
            icon: Receipt,
            description: manager.quickAddDescriptions.expense,
          },
        ]
      : []),
  ];

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        className="animate-pop-in w-screen-gutter max-h-dvh max-w-md overflow-y-auto motion-reduce:animate-none"
        data-testid="quick-add-sheet"
      >
        <DialogHeader>
          <DialogTitle className="text-foreground">{dict.title}</DialogTitle>
          <DialogDescription>{dict.description}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                onClick={() => onOpenChange?.(false)}
                className="border-border bg-card text-foreground hover:bg-muted focus-visible:ring-ring flex min-h-12 items-center gap-4 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <div className="bg-primary-soft text-primary-soft-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex flex-col">
                  <span className="text-foreground font-medium">{action.title}</span>
                  <span className="text-body-sm text-muted-foreground">{action.description}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
