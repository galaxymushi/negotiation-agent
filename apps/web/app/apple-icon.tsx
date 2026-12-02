import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default async function AppleIcon() {
  const buf = await readFile(path.join(process.cwd(), "public", "eve-logo.jpg"));
  const dataUri = `data:image/jpeg;base64,${buf.toString("base64")}`;

  return new ImageResponse(
    <img
      alt="eve"
      height={180}
      src={dataUri}
      style={{ borderRadius: 36, objectFit: "cover" }}
      width={180}
    />,
    size,
  );
}
