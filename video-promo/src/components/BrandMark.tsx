import React from "react";
import { COLORS } from "../theme";

type BrandMarkProps = {
  readonly size?: number;
  readonly barsScale?: readonly [number, number, number];
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 48,
  barsScale = [1, 1, 1],
}) => {
  const radius = Math.round(size * 0.22);
  const barRadius = Math.max(2, Math.round(size * 0.06));

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: COLORS.brandFill,
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: "absolute",
          bottom: "24%",
          left: "24%",
          width: "11%",
          height: "24%",
          borderRadius: barRadius,
          backgroundColor: COLORS.white,
          transformOrigin: "bottom center",
          scale: `1 ${barsScale[0]}`,
        }}
      />
      <span
        style={{
          position: "absolute",
          bottom: "24%",
          left: "44.5%",
          width: "11%",
          height: "40%",
          borderRadius: barRadius,
          backgroundColor: COLORS.white,
          transformOrigin: "bottom center",
          scale: `1 ${barsScale[1]}`,
        }}
      />
      <span
        style={{
          position: "absolute",
          bottom: "24%",
          left: "65%",
          width: "11%",
          height: "54%",
          borderRadius: barRadius,
          backgroundColor: COLORS.white,
          transformOrigin: "bottom center",
          scale: `1 ${barsScale[2]}`,
        }}
      />
    </div>
  );
};
