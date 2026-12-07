"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ShoppingBag, Plus, Package, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BusinessMemberRole } from "@/domain/business";
import type { NavigationDictionary, QuickAddDictionary } from "@/domain/i18n";
import { QuickAddSheet } from "./quick-add-sheet";
import { useOrderAlerts } from "@/features/orders";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useManagerLocale } from "@/components/i18n";
import { syncVirtualKeyboardState, useVirtualKeyboardOpen } from "@/lib/pwa/use-virtual-keyboard";

// One line, truncate as a last resort; icon-only (label stays as accessible name) below 340px.
const LABEL_CLASS = "text-caption max-w-full truncate max-[340px]:sr-only";

const HIGHLIGHT_ITEM_CLASSES =
  "data-[tour-highlighted=true]:relative data-[tour-highlighted=true]:z-50 data-[tour-highlighted=true]:ring-2 data-[tour-highlighted=true]:ring-primary data-[tour-highlighted=true]:ring-offset-2 data-[tour-highlighted=true]:ring-offset-background";

export interface ManagerBottomNavProps {
  navDict: NavigationDictionary;
  quickAddDict: QuickAddDictionary;
  role?: BusinessMemberRole;
}

export function ManagerBottomNav({ navDict, quickAddDict, role = "owner" }: ManagerBottomNavProps) {
  const pathname = usePathname();
  const { manager } = useManagerLocale().dict;
  const { newOrdersCount } = useOrderAlerts();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const isKeyboardOpen = useVirtualKeyboardOpen();

  useEffect(() => {
    syncVirtualKeyboardState();
  }, [pathname]);

  const isActive = (route: string) => {
    if (route === "/manage") {
      return pathname === "/manage";
    }
    return pathname.startsWith(route);
  };

  const isHiddenSubroute =
    pathname.startsWith("/manage/orders/") || pathname.startsWith("/manage/customers/");
  if (isHiddenSubroute) {
    return null;
  }

  return (
    <nav
      aria-label={manager.mobileNavLabel}
      hidden={isKeyboardOpen}
      className="border-border bg-card/95 pb-safe fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-md has-[[data-tour-highlighted=true]]:z-60 md:hidden"
    >
      <div className="grid h-16 grid-cols-5 items-center">
        {/* Dashboard */}
        <Link
          href="/manage"
          data-testid="bottom-nav-dashboard"
          aria-current={isActive("/manage") ? "page" : undefined}
          className={cn(
            "flex min-h-12 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-xs transition-colors",
            HIGHLIGHT_ITEM_CLASSES,
            isActive("/manage")
              ? "text-primary font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <div
            className={cn(
              "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
              isActive("/manage") && "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            <LayoutDashboard className="h-5 w-5" />
          </div>
          <span className={LABEL_CLASS}>{navDict.dashboard}</span>
        </Link>

        {/* Orders */}
        <Link
          href="/manage/orders"
          data-testid="bottom-nav-orders"
          aria-current={isActive("/manage/orders") ? "page" : undefined}
          className={cn(
            "flex min-h-12 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-xs transition-colors",
            HIGHLIGHT_ITEM_CLASSES,
            isActive("/manage/orders")
              ? "text-primary font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <div
            className={cn(
              "relative flex h-7 w-12 items-center justify-center rounded-full transition-colors",
              isActive("/manage/orders") && "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            <ShoppingBag className="h-5 w-5" />
            {newOrdersCount > 0 && (
              <span
                data-testid="orders-nav-badge"
                className="bg-destructive text-destructive-foreground text-micro absolute -top-0.5 right-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-bold"
              >
                {newOrdersCount}
              </span>
            )}
          </div>
          <span className={LABEL_CLASS}>{navDict.orders}</span>
        </Link>

        {/* Quick Add (Center Primary Action) */}
        <QuickAddSheet
          dict={quickAddDict}
          role={role}
          isOpen={quickAddOpen}
          onOpenChange={setQuickAddOpen}
          trigger={
            <Button
              variant="unstyled"
              size="none"
              type="button"
              data-testid="bottom-nav-add"
              aria-label={navDict.add}
              className={cn(
                "group -mt-4 flex min-h-12 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs focus-visible:outline-none",
                HIGHLIGHT_ITEM_CLASSES,
              )}
            >
              <div className="bg-primary text-primary-foreground flex h-12 w-12 items-center justify-center rounded-full shadow-md transition-transform group-hover:opacity-90 active:scale-95">
                <Plus className="h-6 w-6 stroke-[2.5]" />
              </div>
              <span
                className={cn(LABEL_CLASS, "text-muted-foreground group-hover:text-foreground")}
              >
                {navDict.add}
              </span>
            </Button>
          }
        />

        {/* Products */}
        <Link
          href="/manage/products"
          data-testid="bottom-nav-products"
          aria-current={isActive("/manage/products") ? "page" : undefined}
          className={cn(
            "flex min-h-12 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-xs transition-colors",
            HIGHLIGHT_ITEM_CLASSES,
            isActive("/manage/products")
              ? "text-primary font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <div
            className={cn(
              "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
              isActive("/manage/products") && "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            <Package className="h-5 w-5" />
          </div>
          <span className={LABEL_CLASS}>{navDict.products}</span>
        </Link>

        {/* More */}
        <Link
          href="/manage/more"
          data-testid="bottom-nav-more"
          aria-current={isActive("/manage/more") ? "page" : undefined}
          className={cn(
            "flex min-h-12 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-xs transition-colors",
            HIGHLIGHT_ITEM_CLASSES,
            isActive("/manage/more")
              ? "text-primary font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <div
            className={cn(
              "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
              isActive("/manage/more") && "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            <MoreHorizontal className="h-5 w-5" />
          </div>
          <span className={LABEL_CLASS}>{navDict.more}</span>
        </Link>
      </div>
    </nav>
  );
}
