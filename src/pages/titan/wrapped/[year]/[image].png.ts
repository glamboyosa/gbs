import type { APIRoute } from "astro";
import { Resvg } from "@resvg/resvg-js";
import { createElement } from "react";
import satori from "satori";

import inter500 from "@/assets/fonts/cards/inter-500.ttf?inline";
import inter600 from "@/assets/fonts/cards/inter-600.ttf?inline";
import rubikMarkerHatch from "@/assets/fonts/cards/rubik-marker-hatch.ttf?inline";
import { WrappedCard, WrappedFrame, WrappedPreview } from "@/components/titan-wrapped/WrappedCard";
import { wrappedCards, type WrappedCardName } from "@/lib/titan-wrapped";
import { readTitanWrapped } from "@/server/titan";

// Vite inlines each font as a data URL, so the function needs no file reads at run time.
const fontData = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
const fonts = [
  { name: "Inter", data: fontData(inter500), weight: 500 as const },
  { name: "Inter", data: fontData(inter600), weight: 600 as const },
  { name: "Rubik Marker Hatch", data: fontData(rubikMarkerHatch), weight: 400 as const },
];

const isCard = (name: string): name is WrappedCardName => (wrappedCards as readonly string[]).includes(name);

/**
 * Card images for a stored Wrapped: `<card>.png` is a 1080 square to download, `og.png` the link
 * preview, and `frame-<card>.png` a 1200 × 630 frame for the recorded preview video.
 */
export const GET: APIRoute = async ({ params, url }) => {
  const name = params.image ?? "";
  const frameCard = name.startsWith("frame-") ? name.slice("frame-".length) : null;
  if (name !== "og" && !isCard(name) && !(frameCard && isCard(frameCard))) return new Response("Not found", { status: 404 });
  const wrapped = await readTitanWrapped(params.year ?? "");
  if (!wrapped) return new Response("Not found", { status: 404 });
  // Every rendered image lives at ?v=<generatedAt>, so the CDN caches each one for good and a
  // made-up ?v= costs a Redis read and a redirect rather than a render.
  if (url.searchParams.get("v") !== wrapped.generatedAt) {
    const current = new URL(url);
    current.search = `?v=${encodeURIComponent(wrapped.generatedAt)}`;
    return new Response(null, { status: 307, headers: { Location: `${current.pathname}${current.search}`, "Cache-Control": "public, max-age=60, s-maxage=60" } });
  }

  const element = name === "og"
    ? createElement(WrappedPreview, { wrapped })
    : frameCard && isCard(frameCard)
      ? createElement(WrappedFrame, { wrapped, card: frameCard })
      : createElement(WrappedCard, { wrapped, card: name as WrappedCardName, units: { mode: "image", scale: 1 } });
  const square = isCard(name);
  const svg = await satori(element, { width: square ? 1080 : 1200, height: square ? 1080 : 630, fonts });
  const png = new Resvg(svg).render().asPng();
  return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
};
