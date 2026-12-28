import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BrandMark } from "../components/BrandMark";
import { COLORS, FONT_SANS } from "../theme";

export const OutroLockup: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Pattern #6: Outro Staggered Lockup (F1228–F1350 -> local 0..122)
  // 0..4: Clean solid #1b78c8 canvas breath
  // 5..9: BrandMark fades + scales in at dead center, rotated +90deg
  // 10..26: BrandMark slides left (-310px) while rotating 90deg -> 0deg
  // 10..17: Wordmark "Ulanganku" wipes left-to-right via flat clipPath (finishes 9f earlier!)
  // 28..44: Subtitle fades/slides up beneath lockup
  const markVisible = frame >= 5;
  const markOpacity = interpolate(frame, [5, 9], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const markScale = interpolate(frame, [5, 10], [0.65, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const markX = interpolate(frame, [10, 26], [0, -310], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const markRotate = interpolate(frame, [10, 26], [90, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  // Bar micro-bounce settle right after rotation finishes
  const b1 = spring({
    frame: Math.max(0, frame - 20),
    fps,
    config: { damping: 14, stiffness: 200 },
  });
  const b2 = spring({
    frame: Math.max(0, frame - 23),
    fps,
    config: { damping: 14, stiffness: 200 },
  });
  const b3 = spring({
    frame: Math.max(0, frame - 26),
    fps,
    config: { damping: 14, stiffness: 200 },
  });

  const wipeRightPct =
    frame < 10
      ? 100
      : interpolate(frame, [10, 17], [100, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        });

  const subProgress = interpolate(frame, [28, 44], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.brand,
        fontFamily: FONT_SANS,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* Centered BrandMark */}
      {markVisible && (
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "46%",
            translate: `calc(-50% + ${markX}px) -50%`,
            scale: `${markScale}`,
            rotate: `${markRotate}deg`,
            opacity: markOpacity,
          }}
        >
          <BrandMark
            size={128}
            barsScale={[
              interpolate(b1, [0, 1], [0.75, 1]),
              interpolate(b2, [0, 1], [0.75, 1]),
              interpolate(b3, [0, 1], [0.75, 1]),
            ]}
          />
        </div>
      )}

      {/* Wordmark "Ulanganku" with clean clipPath left-to-right wipe */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "46%",
          translate: "calc(-50% + 92px) -50%",
          fontSize: 118,
          fontWeight: 800,
          letterSpacing: "-3.6px",
          color: COLORS.white,
          lineHeight: 1,
          clipPath: `inset(0 ${wipeRightPct}% 0 0)`,
          whiteSpace: "nowrap",
        }}
      >
        Ulanganku
      </div>

      {/* Subtitle */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: "60%",
          textAlign: "center",
          fontSize: 30,
          fontWeight: 600,
          color: COLORS.brandSoftLight,
          opacity: subProgress,
          translate: `0px ${(1 - subProgress) * 18}px`,
        }}
      >
        Platform Ulangan Online untuk Guru &amp; Sekolah · Tanpa Login Murid
      </div>
    </div>
  );
};
