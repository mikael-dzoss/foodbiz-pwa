import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enDictionary, frDictionary } from "@/domain/i18n";
import type { WeeklyHours } from "@/domain/opening-hours";
import { OrderingDetailsDialog } from "../components/ordering-details-dialog";

const weeklyHours: WeeklyHours = {
  mon: [],
  tue: [{ open: "12:00", close: "14:00" }],
  wed: [{ open: "12:00", close: "14:00" }],
  thu: [{ open: "12:00", close: "14:00" }],
  fri: [
    { open: "12:00", close: "14:00" },
    { open: "19:00", close: "02:00" },
  ],
  sat: [{ open: "12:00", close: "16:00" }],
  sun: [],
};

function DialogHarness({
  locale = "en",
  withWeekly = true,
  initialOpen = false,
}: {
  locale?: "en" | "fr";
  withWeekly?: boolean;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const dict = locale === "en" ? enDictionary.storefront : frDictionary.storefront;
  return (
    <>
      <button type="button" data-testid="open-details-trigger" onClick={() => setOpen(true)}>
        Open
      </button>
      <OrderingDetailsDialog
        open={open}
        onOpenChange={setOpen}
        mode="delivery"
        businessName="La Petite Boulangerie"
        minOrderText="€15.00"
        deliveryFeeCents={350}
        standardDeliveryEnabled
        businessSchedule={{ weekly: withWeekly ? weeklyHours : null, exceptions: [] }}
        timeZone="Europe/Paris"
        hoursText="12:00–14:00 · 19:00–02:00 (+1)"
        leadTimeText="~20 min"
        locale={locale}
        dict={dict}
      />
    </>
  );
}

describe("OrderingDetailsDialog (#510)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    // Fri 2026-12-04 12:30 Europe/Paris
    vi.setSystemTime(new Date("2026-12-04T11:30:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.classList.remove("dark");
  });

  it("opens as a centered Dialog (not a bottom Sheet) with initial focus on the details heading", async () => {
    render(<DialogHarness />);
    fireEvent.click(screen.getByTestId("open-details-trigger"));

    const dialog = await screen.findByTestId("ordering-details-dialog");
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog.className).toContain("top-1/2");
    expect(dialog.className).toContain("left-1/2");
    expect(dialog.className).toContain("-translate-x-1/2");
    expect(dialog.className).toContain("-translate-y-1/2");
    expect(dialog.className).not.toContain("bottom-0");

    const heading = screen.getByRole("heading", {
      name: enDictionary.storefront.orderingDetailsTitle,
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("switches in-place between details and full weekly hours while moving focus to the view heading", async () => {
    render(<DialogHarness initialOpen />);
    const dialog = await screen.findByTestId("ordering-details-dialog");

    const detailsHeading = screen.getByRole("heading", {
      name: enDictionary.storefront.orderingDetailsTitle,
    });
    await waitFor(() => expect(document.activeElement).toBe(detailsHeading));
    expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();
    expect(screen.queryByTestId("ordering-details-back-button")).toBeNull();

    // Switch to full weekly hours view
    const seeAllBtn = screen.getByTestId("ordering-details-see-all-hours");
    expect(seeAllBtn.className).toContain("min-h-9");
    fireEvent.click(seeAllBtn);

    expect(screen.queryByTestId("ordering-details-standard-delivery")).toBeNull();
    expect(screen.queryByTestId("ordering-details-see-all-hours")).toBeNull();

    const hoursHeading = screen.getByRole("heading", {
      name: enDictionary.storefront.detailsHours,
    });
    expect(dialog.contains(hoursHeading)).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(hoursHeading));

    const list = screen.getByTestId("ordering-details-all-hours-list");
    expect(list.querySelectorAll("li")).toHaveLength(7);
    expect(
      screen.getByTestId("ordering-details-all-hours-row-fri").getAttribute("data-today"),
    ).toBe("true");

    // Top-left back-arrow icon button returns to details and moves focus to details heading
    const backBtn = screen.getByTestId("ordering-details-back-button");
    expect(backBtn.getAttribute("aria-label")).toBe(enDictionary.storefront.backToOrderingDetails);
    expect(backBtn.className).toContain("min-h-9");
    expect(backBtn.className).toContain("min-w-9");
    fireEvent.click(backBtn);

    expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();
    expect(screen.queryByTestId("ordering-details-back-button")).toBeNull();
    expect(screen.getByTestId("ordering-details-standard-delivery")).toBeDefined();

    const restoredHeading = screen.getByRole("heading", {
      name: enDictionary.storefront.orderingDetailsTitle,
    });
    await waitFor(() => expect(document.activeElement).toBe(restoredHeading));
  });

  it("dismisses on Escape or close button from the hours view and starts on details when reopened", async () => {
    render(<DialogHarness />);

    fireEvent.click(screen.getByTestId("open-details-trigger"));
    fireEvent.click(await screen.findByTestId("ordering-details-see-all-hours"));
    expect(screen.getByTestId("ordering-details-all-hours-list")).toBeDefined();

    // Dismiss via Escape while in hours view
    fireEvent.keyDown(screen.getByTestId("ordering-details-dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("ordering-details-dialog")).toBeNull());

    // Reopening starts on details view
    fireEvent.click(screen.getByTestId("open-details-trigger"));
    await screen.findByTestId("ordering-details-dialog");
    expect(
      screen.getByRole("heading", { name: enDictionary.storefront.orderingDetailsTitle }),
    ).toBeDefined();
    expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();

    // Switch to hours again and dismiss via close button
    fireEvent.click(screen.getByTestId("ordering-details-see-all-hours"));
    expect(screen.getByTestId("ordering-details-all-hours-list")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: enDictionary.storefront.dismiss }));
    await waitFor(() => expect(screen.queryByTestId("ordering-details-dialog")).toBeNull());

    // Reopening starts on details view again
    fireEvent.click(screen.getByTestId("open-details-trigger"));
    await screen.findByTestId("ordering-details-dialog");
    expect(
      screen.getByRole("heading", { name: enDictionary.storefront.orderingDetailsTitle }),
    ).toBeDefined();
    expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();
  });

  it("resets to details if closed externally via the open prop", async () => {
    const baseProps = {
      onOpenChange: vi.fn(),
      mode: "delivery" as const,
      minOrderText: "€15.00",
      deliveryFeeCents: 350,
      standardDeliveryEnabled: true,
      businessSchedule: { weekly: weeklyHours, exceptions: [] },
      timeZone: "Europe/Paris",
      hoursText: "12:00–14:00",
      leadTimeText: "~20 min",
      locale: "en" as const,
      dict: enDictionary.storefront,
    };

    const { rerender } = render(<OrderingDetailsDialog open {...baseProps} />);
    fireEvent.click(screen.getByTestId("ordering-details-see-all-hours"));
    expect(screen.getByTestId("ordering-details-all-hours-list")).toBeDefined();

    rerender(<OrderingDetailsDialog open={false} {...baseProps} />);
    expect(screen.queryByTestId("ordering-details-dialog")).toBeNull();

    rerender(<OrderingDetailsDialog open {...baseProps} />);
    expect(
      screen.getByRole("heading", { name: enDictionary.storefront.orderingDetailsTitle }),
    ).toBeDefined();
    expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();
  });

  it("omits See all hours when weekly schedule is absent", () => {
    render(<DialogHarness withWeekly={false} initialOpen />);
    expect(screen.getByTestId("ordering-details-hours")).toBeDefined();
    expect(screen.queryByTestId("ordering-details-see-all-hours")).toBeNull();
  });

  it("renders French copy across both views", () => {
    render(<DialogHarness locale="fr" initialOpen />);
    expect(
      screen.getByRole("heading", { name: frDictionary.storefront.orderingDetailsTitle }),
    ).toBeDefined();

    fireEvent.click(screen.getByTestId("ordering-details-see-all-hours"));
    expect(
      screen.getByRole("heading", { name: frDictionary.storefront.detailsHours }),
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: frDictionary.storefront.backToOrderingDetails }),
    ).toBeDefined();
    expect(screen.getByTestId("ordering-details-all-hours-today-badge").textContent).toBe(
      frDictionary.storefront.today,
    );
  });

  it.each(["light", "dark"] as const)(
    "has no WCAG 2.2 AA violations across details and hours views in %s mode",
    async (theme) => {
      vi.useRealTimers();
      document.documentElement.classList.toggle("dark", theme === "dark");
      render(<DialogHarness initialOpen />);

      const detailsResults = await axe.run(document.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        rules: { "color-contrast": { enabled: false } },
      });
      expect(detailsResults.violations).toEqual([]);

      fireEvent.click(screen.getByTestId("ordering-details-see-all-hours"));
      const hoursResults = await axe.run(document.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        rules: { "color-contrast": { enabled: false } },
      });
      expect(hoursResults.violations).toEqual([]);
    },
  );
});
