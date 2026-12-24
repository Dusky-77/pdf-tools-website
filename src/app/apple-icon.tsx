import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #818CF8 0%, #4F46E5 100%)",
        }}
      >
        <div
          style={{
            position: "relative",
            width: 104,
            height: 132,
            display: "flex",
            borderRadius: 18,
            background: "#FFFFFF",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: -20,
              right: -20,
              width: 40,
              height: 40,
              borderRadius: 6,
              background: "#C7D2FE",
              transform: "rotate(45deg)",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: 22,
              top: 68,
              width: 60,
              height: 12,
              borderRadius: 6,
              background: "#4F46E5",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: 22,
              top: 90,
              width: 42,
              height: 12,
              borderRadius: 6,
              background: "#6366F1",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: 22,
              top: 112,
              width: 52,
              height: 12,
              borderRadius: 6,
              background: "#818CF8",
            }}
          />
        </div>
      </div>
    ),
    size,
  );
}
