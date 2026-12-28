import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BrandMark } from "../components/BrandMark";
import { Cursor, type CursorMode } from "../components/Cursor";
import { COLORS, FONT_MONO, FONT_SANS } from "../theme";

const THINKING_STEPS = [
  "Menggunakan MCP: ulanganku-mcp",
  "Memilih dari 24 template bawaan & batch hingga 200 soal",
  "Menyeimbangkan distribusi kunci A/B/C/D & 9 format jawaban",
  "Mengaktifkan timer server, auto-save sesi & aksara Jawa",
  "Menyiapkan koreksi AI otomatis + ulasan soal salah",
  "Menerbitkan tautan ulanganku.app/uts-ipa-8a · Siap dikerjakan",
];

export const Act2ThinkingPublish: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entry settle from Act 1 whip-zoom (local 0..10)
  const entryOpacity = interpolate(frame, [0, 7], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Shot phases:
  // 0..43: Shot 06 Macro Header
  // 44..80: Shot 07 Pullback scrolling reasoning trace
  // 81..125: Shot 08 Punch-in 1.55x + Vertical whip-scroll exit (113..132)
  // 113..175: Shot 09 Deliverable Publish Card + Click
  const isMacroHeader = frame < 44;
  const isPunchIn = frame >= 81;

  // Pattern #5B: Vertical Whip-Scroll (113..132)
  const whipProgress = interpolate(frame, [113, 132], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const thinkingY = -whipProgress * 1120;
  const publishY = (1 - whipProgress) * 1120;
  const kineticStretchY = interpolate(
    frame,
    [113, 121, 132],
    [1, 1.12, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

  // Pattern #4: Spring-driven upward row progression in Thinking Trace
  const s1 = spring({
    frame: Math.max(0, frame - 44),
    fps,
    config: { damping: 200 },
  });
  const s2 = spring({
    frame: Math.max(0, frame - 56),
    fps,
    config: { damping: 200 },
  });
  const s3 = spring({
    frame: Math.max(0, frame - 68),
    fps,
    config: { damping: 200 },
  });
  const s4 = spring({
    frame: Math.max(0, frame - 82),
    fps,
    config: { damping: 200 },
  });
  const s5 = spring({
    frame: Math.max(0, frame - 96),
    fps,
    config: { damping: 200 },
  });

  const activeStepFloat = 0 + s1 + s2 + s3 + s4 + s5;
  const rowHeight = 76;
  // Keep bottom active row aligned at row index 2 inside 3-row viewport
  const scrollOffset = Math.max(0, activeStepFloat - 2) * rowHeight;

  // Shot 06..08 camera scale
  const traceScale = isMacroHeader
    ? interpolate(frame, [0, 9], [1.22, 1.05], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      })
    : isPunchIn
      ? 1.48
      : 0.96;

  // Shot 09 Publish Cursor & Button Click
  const cursorVisible = frame >= 136;
  const cursorX = interpolate(frame, [136, 158], [1480, 1352], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const cursorY = interpolate(frame, [136, 158], [860, 616], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const cursorMode: CursorMode = frame >= 153 ? "pointer" : "arrow";
  const btnHovered = frame >= 153;
  const btnPressed = frame >= 169 && frame <= 175;
  const btnScale = btnPressed
    ? interpolate(frame, [169, 172, 175], [1, 0.9, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: frame >= 120 ? COLORS.bgDeep : COLORS.bgDark,
        fontFamily: FONT_SANS,
        overflow: "hidden",
        opacity: entryOpacity,
      }}
    >
      {/* THINKING TRACE LAYER */}
      {whipProgress < 1 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            translate: `0px ${thinkingY}px`,
            scale: `1 ${kineticStretchY}`,
          }}
        >
          <div
            style={{
              width: 1120,
              transformOrigin: isPunchIn ? "140px 260px" : "560px 180px",
              scale: `${traceScale}`,
            }}
          >
            {/* Header with 3 animated dots */}
            {!isPunchIn && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 20,
                  marginBottom: 28,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 999,
                        backgroundColor: COLORS.brandFill,
                        translate: `0px ${Math.sin(frame * 0.35 + i * 1.1) * 7}px`,
                      }}
                    />
                  ))}
                </div>
                <span
                  style={{
                    fontSize: 48,
                    fontWeight: 700,
                    letterSpacing: "-1.2px",
                    color: COLORS.white,
                  }}
                >
                  Menyusun ulangan...
                </span>
              </div>
            )}

            {/* Shot 06: Simple 2-line macro reveal */}
            {isMacroHeader ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  paddingLeft: 8,
                  opacity: interpolate(frame, [8, 20], [0, 1], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  }),
                }}
              >
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: 6,
                    backgroundColor: COLORS.brand,
                    color: COLORS.white,
                    fontFamily: FONT_MONO,
                    fontSize: 18,
                    fontWeight: 700,
                  }}
                >
                  MCP
                </span>
                <span
                  style={{
                    fontSize: 36,
                    fontWeight: 600,
                    color: COLORS.inkDark,
                  }}
                >
                  Menggunakan MCP: ulanganku-mcp
                </span>
              </div>
            ) : (
              /* Shot 07 & 08: Masked Scrolling Log (Zero gradient mask: overflow hidden + per-row discrete opacity) */
              <div
                style={{
                  borderLeft: `2px solid ${COLORS.lineStrongDark}`,
                  paddingLeft: 28,
                  height: rowHeight * 3,
                  overflow: "hidden",
                  position: "relative",
                }}
              >
                <div style={{ translate: `0px ${-scrollOffset}px` }}>
                  {THINKING_STEPS.map((step, idx) => {
                    const distFromActive = Math.abs(activeStepFloat - idx);
                    const rowOpacity =
                      idx > activeStepFloat + 0.3
                        ? 0
                        : distFromActive < 0.45
                          ? 1
                          : distFromActive < 1.45
                            ? 0.56
                            : 0.24;
                    const isActive = distFromActive < 0.45;

                    return (
                      <div
                        key={step}
                        style={{
                          height: rowHeight,
                          display: "flex",
                          alignItems: "center",
                          gap: 14,
                          opacity: rowOpacity,
                          fontSize: 30,
                          fontWeight: isActive ? 700 : 500,
                          color: isActive ? COLORS.white : COLORS.mutedDark,
                          whiteSpace: "nowrap",
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: 999,
                            backgroundColor: isActive
                              ? COLORS.brandFill
                              : COLORS.lineStrongDark,
                            flexShrink: 0,
                          }}
                        />
                        <span>{step}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DELIVERABLE PUBLISH LAYER (Shot 09) */}
      {frame >= 113 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            translate: `0px ${publishY}px`,
            scale: `1 ${kineticStretchY}`,
          }}
        >
          <div style={{ width: 960 }}>
            {/* Line 1 + inline monospace URL chip */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 14,
                fontSize: 38,
                fontWeight: 700,
                color: COLORS.white,
                letterSpacing: "-0.8px",
              }}
            >
              <span>Ulangan siap dibagikan</span>
              <span
                style={{
                  padding: "6px 16px",
                  borderRadius: 10,
                  backgroundColor: COLORS.surfaceDark,
                  border: `1px solid ${COLORS.lineStrongDark}`,
                  fontFamily: FONT_MONO,
                  fontSize: 28,
                  fontWeight: 700,
                  color: COLORS.brandTextDark,
                }}
              >
                ulanganku.app/uts-ipa-8a
              </span>
            </div>

            {/* Line 2 */}
            <div
              style={{
                marginTop: 12,
                fontSize: 28,
                fontWeight: 500,
                color: COLORS.mutedDark,
              }}
            >
              40 soal · 9 format · Timer 45 mnt · Tanpa login murid
            </div>

            {/* Flat Deliverable Card */}
            <div
              style={{
                marginTop: 34,
                padding: "26px 30px",
                borderRadius: 16,
                backgroundColor: COLORS.surfaceDark,
                border: `1px solid ${COLORS.lineStrongDark}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 24,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
                <BrandMark size={66} />
                <div>
                  <div
                    style={{
                      fontSize: 32,
                      fontWeight: 800,
                      letterSpacing: "-0.6px",
                      color: COLORS.white,
                    }}
                  >
                    UTS IPA &amp; Bahasa Jawa 8A
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "4px 12px",
                      borderRadius: 999,
                      backgroundColor: COLORS.okSoftDark,
                      color: COLORS.okDark,
                      fontSize: 15,
                      fontWeight: 800,
                      letterSpacing: "0.6px",
                    }}
                  >
                    TERBIT · SIAP DIKERJAKAN
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 999,
                  backgroundColor: btnPressed
                    ? COLORS.brandTextDark
                    : btnHovered
                      ? COLORS.brandFill
                      : COLORS.brand,
                  display: "grid",
                  placeItems: "center",
                  scale: `${btnScale}`,
                  flexShrink: 0,
                }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 12H19M19 12L13 6M19 12L13 18"
                    stroke={COLORS.white}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          </div>

          {cursorVisible && (
            <Cursor
              x={cursorX}
              y={cursorY}
              mode={cursorMode}
              scale={btnPressed ? 1.1 : 1.25}
            />
          )}
        </div>
      )}
    </div>
  );
};
