import type { Repositories } from "@/domain/repositories";
import {
  createSupabaseRepositories,
  INVITATION_SAFE_COLUMNS,
  type SupabaseClientFactory,
} from "./adapter";

let singletonInstance: Repositories | null = null;

export function getSupabaseRepositories(): Repositories {
  if (!singletonInstance) {
    singletonInstance = createSupabaseRepositories();
  }
  return singletonInstance;
}

export { createSupabaseRepositories, INVITATION_SAFE_COLUMNS };
export type { SupabaseClientFactory };
