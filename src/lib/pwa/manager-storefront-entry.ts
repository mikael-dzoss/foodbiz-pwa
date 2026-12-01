const MANAGER_STOREFRONT_ENTRY_KEY = "foodbiz:manager-storefront-entry";

export function markManagerStorefrontEntry(): void {
  try {
    window.sessionStorage.setItem(MANAGER_STOREFRONT_ENTRY_KEY, "1");
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts; fail closed.
  }
}

export function hasManagerStorefrontEntry(): boolean {
  try {
    return window.sessionStorage.getItem(MANAGER_STOREFRONT_ENTRY_KEY) === "1";
  } catch {
    return false;
  }
}
