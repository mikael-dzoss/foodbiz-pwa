export const REPLAY_MANAGER_TOUR_EVENT = "foodbiz:replay-manager-tour";

export function dispatchReplayManagerTour(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(REPLAY_MANAGER_TOUR_EVENT));
  }
}
