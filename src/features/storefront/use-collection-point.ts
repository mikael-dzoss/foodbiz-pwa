"use client";

import { useEffect, useMemo } from "react";
import type { StorefrontCollectionPoint } from "@/domain/collection-point";
import { useCartOptional } from "./context/cart-context";
import {
  isDeliveryChoiceValid,
  resolveDeliveryChoice,
  type ResolvedDeliveryChoice,
} from "./delivery-options";

export interface UseCollectionPointResult extends ResolvedDeliveryChoice {
  /** Persists a new pickup choice (`"shop"` or relay UUID, or `null` to clear). */
  readonly selectCollectionPoint: (choice: string | null) => void;
}

const NOOP = () => {};

/**
 * Resolves the persisted storefront collection point against the current catalog and clears it
 * from storage automatically when the chosen option disappears or becomes disabled (#386).
 */
export function useCollectionPoint(
  standardDeliveryEnabled: boolean,
  collectionPoints: readonly StorefrontCollectionPoint[],
): UseCollectionPointResult {
  const cart = useCartOptional();
  const storedChoice = cart?.collectionPointChoice ?? null;
  const setStoredChoice = cart?.setCollectionPointChoice;

  useEffect(() => {
    if (!setStoredChoice || storedChoice === null) return;
    if (!isDeliveryChoiceValid(storedChoice, standardDeliveryEnabled, collectionPoints)) {
      setStoredChoice(null);
    }
  }, [storedChoice, standardDeliveryEnabled, collectionPoints, setStoredChoice]);

  const resolved = useMemo(
    () => resolveDeliveryChoice(storedChoice, standardDeliveryEnabled, collectionPoints),
    [storedChoice, standardDeliveryEnabled, collectionPoints],
  );

  return useMemo(
    () => ({
      ...resolved,
      selectCollectionPoint: setStoredChoice ?? NOOP,
    }),
    [resolved, setStoredChoice],
  );
}
