import { serializeJsonLd } from "./seo";

/** Inline schema.org JSON-LD; the serializer escapes `<` so the payload cannot close the tag. */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      data-testid="json-ld"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
