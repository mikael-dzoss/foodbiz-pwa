import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { enDictionary } from "@/domain/i18n";
import type { WeeklyHours } from "@/domain/opening-hours";
import type { CollectionPoint } from "@/domain/collection-point";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock";
import { CollectionPointsSettings } from "../components/collection-points-settings";
import {
  createCollectionPointAction,
  deleteCollectionPointAction,
  reorderCollectionPointsAction,
  updateCollectionPointAction,
} from "../collection-point-actions";

const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("../collection-point-actions", () => ({
  createCollectionPointAction: vi.fn(),
  updateCollectionPointAction: vi.fn(),
  deleteCollectionPointAction: vi.fn(),
  reorderCollectionPointsAction: vi.fn(),
}));

const createMock = vi.mocked(createCollectionPointAction);
const updateMock = vi.mocked(updateCollectionPointAction);
const deleteMock = vi.mocked(deleteCollectionPointAction);
const reorderMock = vi.mocked(reorderCollectionPointsAction);

const range = [{ open: "09:00", close: "17:00" }];
const weekly: WeeklyHours = {
  mon: range,
  tue: range,
  wed: range,
  thu: range,
  fri: range,
  sat: [],
  sun: [],
};

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function location(
  overrides: Partial<CollectionPoint> & Pick<CollectionPoint, "id">,
): CollectionPoint {
  return {
    businessId: DEMO_BUSINESS_ID,
    name: "Relay",
    description: null,
    address: "1 rue A",
    postcode: "75001",
    feeCents: 0,
    weeklyHours: null,
    isActive: true,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const relayA = location({ id: A, name: "Relay A", feeCents: 250, weeklyHours: weekly });
const relayB = location({ id: B, name: "Relay B", isActive: false, sortOrder: 1 });

function renderPage(initial: CollectionPoint[] = [relayA, relayB]) {
  return render(
    <ToastProvider>
      <CollectionPointsSettings initial={initial} locale="en" />
    </ToastProvider>,
  );
}

const limitRefusal = {
  ok: false as const,
  code: "CONFLICT" as const,
  message: "refused",
  reason: "COLLECTION_POINTS_LIMIT",
};
const refusalText = enDictionary.common.actionReasons.COLLECTION_POINTS_LIMIT;

describe("CollectionPointsSettings (#385)", () => {
  beforeEach(() => {
    replaceMock.mockReset();
    for (const mock of [createMock, updateMock, deleteMock, reorderMock]) {
      mock.mockReset();
    }
  });

  it("renders the points with fee/Free, hours summary, verb-only edit prefix, and the inactive badge", () => {
    renderPage();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("pickup-shop-row")).toBeNull();
    expect(screen.getByRole("heading", { name: "Collection points", level: 2 })).toBeDefined();
    const a = screen.getByTestId(`collection-point-row-${A}`);
    const editBtn = screen.getByTestId(`collection-point-edit-${A}`);
    expect(editBtn.textContent).toMatch(/^Edit Relay A/);
    expect(editBtn.textContent).not.toContain("Relay ARelay A");
    expect(a.textContent).toContain("1 rue A, 75001");
    expect(screen.getByTestId(`collection-point-fee-${A}`).textContent).toContain("2.50");
    expect(screen.getByTestId(`collection-point-hours-${A}`).textContent).toContain("09:00");
    expect(within(a).queryByText("Inactive")).toBeNull();
    expect(screen.getByTestId(`collection-point-fee-${B}`).textContent).toBe("Free");
    expect(screen.getByTestId(`collection-point-hours-${B}`).textContent).toBe(
      "Same as shop hours",
    );
    expect(screen.getByTestId(`collection-point-inactive-${B}`).textContent).toBe("Inactive");
  });

  it("marks stored point fees as overridden while keeping the edit input editable (#429)", () => {
    render(
      <ToastProvider>
        <CollectionPointsSettings
          initial={[relayA]}
          collectionPointFeeOverrideEnabled
          collectionPointFeeOverrideCents={100}
          locale="en"
        />
      </ToastProvider>,
    );

    expect(screen.getByTestId("collection-point-fee-override-notice").textContent).toContain(
      "shared fee",
    );
    expect(screen.getByTestId(`collection-point-overridden-${A}`).textContent).toBe(
      "Overridden by shared fee",
    );
    fireEvent.click(screen.getByTestId(`collection-point-edit-${A}`));
    expect(screen.getByTestId("collection-point-fee-overridden-hint").textContent).toContain(
      "Overridden by shared fee",
    );
    const feeInput = screen.getByTestId("collection-point-fee") as HTMLInputElement;
    expect(feeInput.disabled).toBe(false);
    expect(feeInput.value).toMatch(/2[.,]50/);
  });

  it("shows the empty state without relay locations", () => {
    renderPage([]);
    expect(screen.getByTestId("collection-points-empty")).toBeDefined();
  });

  it("adds a location from the sheet and appends it to the list", async () => {
    const created = location({ id: A, name: "New relay", feeCents: 150, sortOrder: 0 });
    createMock.mockResolvedValue({ ok: true, data: created });
    renderPage([]);
    fireEvent.click(screen.getByTestId("collection-point-add"));
    expect(screen.getByTestId("collection-point-hours-hint")).toBeDefined();
    fireEvent.change(screen.getByTestId("collection-point-name"), {
      target: { value: "New relay" },
    });
    fireEvent.change(screen.getByTestId("collection-point-address"), {
      target: { value: "2 rue B" },
    });
    fireEvent.change(screen.getByTestId("collection-point-postcode"), {
      target: { value: "75002" },
    });
    fireEvent.change(screen.getByTestId("collection-point-fee"), { target: { value: "1,5" } });
    fireEvent.click(screen.getByTestId("collection-point-save"));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock).toHaveBeenCalledWith({
      name: "New relay",
      description: null,
      address: "2 rue B",
      postcode: "75002",
      feeCents: 150,
      isActive: true,
    });
    await waitFor(() => expect(screen.getByTestId(`collection-point-row-${A}`)).toBeDefined());
    // Stays open in edit mode so "Edit hours" is reachable right away.
    expect(screen.getByTestId("collection-point-edit-hours")).toBeDefined();
  });

  it("blocks invalid input with localized field errors", () => {
    renderPage([]);
    fireEvent.click(screen.getByTestId("collection-point-add"));
    fireEvent.change(screen.getByTestId("collection-point-postcode"), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("collection-point-save"));
    expect(createMock).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a name")).toBeDefined();
    expect(screen.getByText("Enter an address")).toBeDefined();
    expect(screen.getByText("Postcode must be 5 digits")).toBeDefined();
  });

  it("edits a location, shows read-only hours and links to the hours sub-page", async () => {
    updateMock.mockResolvedValue({ ok: true, data: { ...relayA, name: "Renamed" } });
    renderPage();
    fireEvent.click(screen.getByTestId(`collection-point-edit-${A}`));
    expect(screen.getByTestId("collection-point-hours-summary")).toBeDefined();
    expect(screen.getByTestId("collection-point-edit-hours").getAttribute("href")).toBe(
      `/manage/settings/collection-points/${A}/hours`,
    );
    fireEvent.change(screen.getByTestId("collection-point-name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByTestId("collection-point-save"));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock.mock.calls[0][0]).toMatchObject({ id: A, name: "Renamed", feeCents: 250 });
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("weeklyHours");
    await waitFor(() => expect(screen.getByText("Renamed")).toBeDefined());
  });

  it("shows 'Same as shop hours' in the sheet when the location has no hours of its own", () => {
    renderPage();
    fireEvent.click(screen.getByTestId(`collection-point-edit-${B}`));
    expect(screen.getByTestId("collection-point-hours-shop").textContent).toBe(
      "Same as shop hours",
    );
  });

  it("shows the localized reason inline and keeps the sheet open when reactivation hits the collection point limit", async () => {
    updateMock.mockResolvedValue(limitRefusal);
    renderPage([relayB]);
    fireEvent.click(screen.getByTestId(`collection-point-edit-${B}`));
    fireEvent.click(screen.getByTestId("collection-point-active"));
    fireEvent.click(screen.getByTestId("collection-point-save"));
    expect((await screen.findByTestId("collection-point-form-error")).textContent).toContain(
      refusalText,
    );
    expect(screen.getByTestId("collection-point-sheet")).toBeDefined();
  });

  it("deletes after confirmation", async () => {
    deleteMock.mockResolvedValue({ ok: true, data: undefined });
    renderPage();
    fireEvent.click(screen.getByTestId(`collection-point-edit-${A}`));
    fireEvent.click(screen.getByTestId("collection-point-delete"));
    fireEvent.click(screen.getByTestId("collection-point-delete-dialog-cancel"));
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("collection-point-delete"));
    fireEvent.click(screen.getByTestId("collection-point-delete-dialog-confirm"));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith({ id: A }));
    await waitFor(() => expect(screen.queryByTestId(`collection-point-row-${A}`)).toBeNull());
  });

  it("shows the refusal when the delete is refused", async () => {
    deleteMock.mockResolvedValue(limitRefusal);
    renderPage([relayA]);
    fireEvent.click(screen.getByTestId(`collection-point-edit-${A}`));
    fireEvent.click(screen.getByTestId("collection-point-delete"));
    fireEvent.click(screen.getByTestId("collection-point-delete-dialog-confirm"));
    expect((await screen.findByTestId("collection-point-form-error")).textContent).toContain(
      refusalText,
    );
    expect(screen.getByTestId(`collection-point-row-${A}`)).toBeDefined();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("collection-point-form-error")),
    );
  });

  it("reorders with the move buttons and disables the edges", async () => {
    reorderMock.mockResolvedValue({
      ok: true,
      data: [
        { ...relayB, sortOrder: 0 },
        { ...relayA, sortOrder: 1 },
      ],
    });
    renderPage();
    expect((screen.getByTestId(`collection-point-up-${A}`) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByTestId(`collection-point-down-${B}`) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByTestId(`collection-point-down-${A}`));
    await waitFor(() => expect(reorderMock).toHaveBeenCalledWith({ ids: [B, A] }));
    await waitFor(() => {
      const rows = within(screen.getByTestId("collection-points-list")).getAllByRole("listitem");
      expect(rows[0].getAttribute("data-testid")).toBe(`collection-point-row-${B}`);
    });
    expect(screen.getByTestId("collection-points-announcement").textContent).toBe(
      "Relay A moved to position 2 of 2",
    );
    // A now sits at the bottom edge, so focus moves to its up button.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId(`collection-point-up-${A}`)),
    );
  });

  it("ignores move clicks while busy (aria-disabled guard)", async () => {
    let resolve: (
      value: Awaited<ReturnType<typeof reorderCollectionPointsAction>>,
    ) => void = () => {};
    reorderMock.mockReturnValue(new Promise((r) => (resolve = r)));
    renderPage();
    fireEvent.click(screen.getByTestId(`collection-point-down-${A}`));
    const up = screen.getByTestId(`collection-point-up-${B}`);
    await waitFor(() => expect(up.getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(up);
    expect(reorderMock).toHaveBeenCalledTimes(1);
    resolve({ ok: true, data: [relayB, relayA] });
  });

  it("explains with a static Alert (role='none') when collection points are off and keeps the list editable (#416)", () => {
    render(
      <ToastProvider>
        <CollectionPointsSettings
          collectionPointServiceEnabled={false}
          initial={[relayA]}
          locale="en"
        />
      </ToastProvider>,
    );
    const notice = screen.getByTestId("collection-point-service-off-notice");
    expect(notice.getAttribute("role")).toBeNull();
    expect(notice.textContent).toContain("Collection points are turned off in Ordering settings");
    const orderingLink = screen.getByTestId("collection-point-service-off-ordering-link");
    expect(orderingLink.getAttribute("href")).toBe("/manage/settings/ordering");
    expect(screen.getByTestId("collection-points-count").textContent).toBe("1 of 20");
    expect(screen.getByTestId(`collection-point-edit-${A}`)).toBeDefined();
  });

  it("opens the add sheet immediately when initialAction='new' and strips the query param once (#416)", () => {
    render(
      <ToastProvider>
        <CollectionPointsSettings initial={[]} initialAction="new" locale="en" />
      </ToastProvider>,
    );
    expect(screen.getByTestId("collection-point-sheet")).toBeDefined();
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/manage/settings/collection-points", {
      scroll: false,
    });
  });

  it("hints the 20-location limit and ties it to the disabled Add button", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      location({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        name: `R${i}`,
        sortOrder: i,
      }),
    );
    renderPage(many);
    const add = screen.getByTestId("collection-point-add") as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.getAttribute("aria-describedby")).toBe("collection-points-limit");
    expect(screen.getByTestId("collection-points-limit").textContent).toBe(
      "20 collection points maximum",
    );
  });

  it("names the location in the delete dialog and refocuses Add after deleting", async () => {
    deleteMock.mockResolvedValue({ ok: true, data: undefined });
    renderPage();
    fireEvent.click(screen.getByTestId(`collection-point-edit-${A}`));
    fireEvent.click(screen.getByTestId("collection-point-delete"));
    expect(screen.getByText("Delete Relay A?")).toBeDefined();
    fireEvent.click(screen.getByTestId("collection-point-delete-dialog-confirm"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("collection-point-add")),
    );
  });
});
