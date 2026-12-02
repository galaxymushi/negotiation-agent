import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ size: string }> },
) {
  const { size } = await context.params;
  const px = size === "512" ? 512 : 192;
  const buf = await readFile(path.join(process.cwd(), "public", "eve-logo.jpg"));
  const dataUri = `data:image/jpeg;base64,${buf.toString("base64")}`;

  return new ImageResponse(
    <img
      alt="eve"
      height={px}
      src={dataUri}
      style={{ borderRadius: Math.round(px * 0.2), objectFit: "cover" }}
      width={px}
    />,
    { width: px, height: px },
  );
}
