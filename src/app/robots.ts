import type { MetadataRoute } from "next";
import { buildRobots, getSeoOrigin } from "@/features/storefront/seo";

export default function robots(): MetadataRoute.Robots {
  return buildRobots(getSeoOrigin());
}
