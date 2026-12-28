import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { BrandMark } from "../components/BrandMark";
import { Cursor, type CursorMode } from "../components/Cursor";
import { COLORS, FONT_MONO, FONT_SANS } from "../theme";

const LINE1_SEG_A = "Gunakan ";
const LINE1_SEG_B = "@ulanganku-mcp";
const LINE1_SEG_C = " untuk buat ulangan IPA & Bahasa Jawa 40 soal";
const LINE2_PART_A = "9 format soal, timer 45 menit, ";
const LINE2_PART_B = "penilaian AI otomatis & tautan tanpa login";

const sliceText = (
  text: string,
  frame: number,
  startFrame: number,
  endFrame: number
): string => {
  if (frame < startFrame) return "";
  if (frame >= endFrame) return text;
  const count = Math.floor(
    interpolate(frame, [startFrame, endFrame], [0, text.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    })
  );
  return text.slice(0, count);
};

export const Act1PromptUI: React.FC = () => {
  const frame = useCurrentFrame();

  // Mode toggle state (clicks Task/AI+MCP at frame 45)
  const isAiMode = frame >= 45;
  const pillSlide = interpolate(frame, [45, 56], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  // Placeholder visibility
  const placeholderOpacity =
    frame < 45
      ? 1
      : frame < 47
        ? 0
        : interpolate(frame, [47, 58], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

  // Typed segments
  const l1a = sliceText(LINE1_SEG_A, frame, 118, 134);
  const l1b = sliceText(LINE1_SEG_B, frame, 136, 174);
  const l1c = sliceText(LINE1_SEG_C, frame, 196, 274);
  const l2a = sliceText(LINE2_PART_A, frame, 280, 318);
  const l2b = sliceText(LINE2_PART_B, frame, 326, 392);

  const hasTyped = frame >= 118;
  const skillResolved = frame >= 193;
  const showDropdown = frame >= 146 && frame < 193;

  // Pattern #2: Active-clause dimming (5 frames after cut)
  const line1Opacity =
    frame < 278
      ? 1
      : interpolate(frame, [278, 283], [1, 0.32], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  const line2PartAOpacity =
    frame < 322
      ? 1
      : interpolate(frame, [322, 327], [1, 0.32], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  // Caret blink
  const isTyping =
    (frame >= 118 && frame <= 274) ||
    (frame >= 280 && frame <= 318) ||
    (frame >= 326 && frame <= 392);
  const showCaret =
    frame >= 116 &&
    frame < 403 &&
    (isTyping || Math.floor(frame / 12) % 2 === 0);

  // Pattern #3: Flat no-gradient crisp color wipe on "Gemini AI" (frames 408..435)
  const wipeRightPct =
    frame < 403
      ? 0
      : interpolate(frame, [408, 435], [100, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        });
  const geminiBaseColor = frame < 403 ? COLORS.mutedDark : COLORS.dimDark;

  // Submit button states
  const submitHovered = frame >= 456 && frame < 488;
  const submitPressed = frame >= 478 && frame <= 485;
  const submitBg = submitPressed
    ? COLORS.brandTextDark
    : submitHovered
      ? COLORS.brandFill
      : COLORS.brand;
  const submitScale = submitPressed
    ? interpolate(frame, [478, 481, 485], [1, 0.9, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;

  // Pattern #1: Virtual Camera Rig (Stepped Hard Cuts + Drift + Caret Pan + Whip-Zoom Exit)
  let camScale = 1;
  let focusX = 960;
  let focusY = 540;

  if (frame < 116) {
    // Shot 01: Wide establishing 1x
    camScale = 1;
    focusX = 960;
    focusY = 540;
  } else if (frame < 278) {
    // Shot 02: Macro Line 1 + Autocomplete + Caret Tracking Pan
    camScale = 2.25;
    if (frame < 196) {
      focusX = interpolate(frame, [116, 195], [700, 745], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      focusY = 535;
    } else {
      focusX = interpolate(frame, [196, 277], [745, 1155], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      focusY = interpolate(frame, [196, 214], [535, 490], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
    }
  } else if (frame < 322) {
    // Shot 03: Carriage-return cut to Line 2 left
    camScale = 2.3;
    focusX = interpolate(frame, [278, 321], [705, 750], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    focusY = 515;
  } else if (frame < 403) {
    // Shot 04: Horizontal jump-pan cut to Line 2 right
    camScale = 2.3;
    focusX = interpolate(frame, [322, 402], [1035, 1145], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.quad),
    });
    focusY = 515;
  } else if (frame < 482) {
    // Shot 05: Macro bottom-right corner ("Gemini AI" + Submit button)
    camScale = 2.7;
    focusX = interpolate(frame, [403, 481], [1295, 1340], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    focusY = 585;
  } else {
    // Pattern #5A: Fast Whip-Zoom Exit (482..494)
    camScale = interpolate(frame, [482, 494], [2.7, 4.4], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.in(Easing.cubic),
    });
    focusX = interpolate(frame, [482, 494], [1340, 1405], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    focusY = interpolate(frame, [482, 494], [585, 602], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  }

  const sceneOpacity =
    frame < 487
      ? 1
      : interpolate(frame, [487, 494], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  // Cursor choreography in 1920x1080 stage coordinates
  let cursorVisible = false;
  let cursorX = 1280;
  let cursorY = 900;
  let cursorMode: CursorMode = "arrow";
  let cursorScale = 1;

  if (frame >= 24 && frame < 116) {
    cursorVisible = true;
    if (frame < 62) {
      cursorX = interpolate(frame, [24, 42], [1260, 1020], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      cursorY = interpolate(frame, [24, 42], [890, 745], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      cursorMode = frame >= 38 ? "pointer" : "arrow";
      if (frame >= 45 && frame <= 50) cursorScale = 0.9;
    } else {
      cursorX = interpolate(frame, [62, 88], [1020, 540], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });
      cursorY = interpolate(frame, [62, 88], [745, 485], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });
      cursorMode = frame >= 84 ? "ibeam" : "arrow";
    }
  } else if (frame >= 403 && frame < 490) {
    cursorVisible = true;
    cursorScale = 0.85;
    if (frame < 440) {
      cursorX = interpolate(frame, [403, 438], [1220, 1305], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.quad),
      });
      cursorY = 626;
      cursorMode = "arrow";
    } else {
      cursorX = interpolate(frame, [440, 464], [1305, 1398], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });
      cursorY = interpolate(frame, [440, 464], [626, 608], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });
      cursorMode = frame >= 456 ? "pointer" : "arrow";
      if (frame >= 478 && frame <= 484) cursorScale = 0.78;
    }
  }

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgDark,
        fontFamily: FONT_SANS,
        overflow: "hidden",
        opacity: sceneOpacity,
      }}
    >
      {/* Outer camera scale wrapper */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "960px 540px",
          scale: `${camScale}`,
        }}
      >
        {/* Inner camera pan wrapper */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            translate: `${960 - focusX}px ${540 - focusY}px`,
          }}
        >
          {/* Brand Top Pill */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 238,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 10,
            }}
          >
            <BrandMark size={28} />
            <span
              style={{
                fontSize: 20,
                fontWeight: 800,
                letterSpacing: "-0.6px",
                color: COLORS.inkDark,
              }}
            >
              Ulanganku
            </span>
          </div>

          {/* Hero Heading */}
          <h1
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 296,
              margin: 0,
              textAlign: "center",
              fontSize: 52,
              fontWeight: 700,
              letterSpacing: "-1.5px",
              color: COLORS.white,
            }}
          >
            {isAiMode
              ? "Susun ulangan otomatis bersama Ulanganku"
              : "Mau buat ulangan apa hari ini?"}
          </h1>

          {/* Prompt Card */}
          <div
            style={{
              position: "absolute",
              left: 470,
              top: 396,
              width: 980,
              minHeight: 236,
              padding: "28px 32px 22px",
              borderRadius: 20,
              backgroundColor: COLORS.surfaceDark,
              border: `1px solid ${COLORS.lineStrongDark}`,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              boxSizing: "border-box",
            }}
          >
            {/* Prompt Input Text */}
            <div
              style={{
                position: "relative",
                minHeight: 112,
                fontSize: 28,
                fontWeight: 400,
                lineHeight: 1.48,
                color: COLORS.white,
              }}
            >
              {!hasTyped ? (
                <div
                  style={{
                    color: COLORS.mutedDark,
                    opacity: placeholderOpacity,
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  {frame >= 116 && showCaret && (
                    <span
                      style={{
                        display: "inline-block",
                        width: 3,
                        height: 34,
                        marginRight: 4,
                        backgroundColor: COLORS.brandFill,
                        borderRadius: 2,
                      }}
                    />
                  )}
                  <span>
                    {isAiMode
                      ? "Deskripsikan ulangan & materi..."
                      : "Tulis soal manual..."}
                  </span>
                </div>
              ) : (
                <div>
                  {/* Line 1 */}
                  <div style={{ opacity: line1Opacity }}>
                    <span>{l1a}</span>
                    <span
                      style={{
                        fontWeight: skillResolved ? 800 : 400,
                        color: skillResolved
                          ? COLORS.brandTextDark
                          : COLORS.white,
                      }}
                    >
                      {l1b}
                    </span>
                    <span>{l1c}</span>
                    {frame < 278 && showCaret && (
                      <span
                        style={{
                          display: "inline-block",
                          width: 3,
                          height: 32,
                          verticalAlign: "text-bottom",
                          marginLeft: 2,
                          backgroundColor: COLORS.brandFill,
                          borderRadius: 2,
                        }}
                      />
                    )}
                  </div>

                  {/* Line 2 */}
                  {frame >= 278 && (
                    <div>
                      <span style={{ opacity: line2PartAOpacity }}>{l2a}</span>
                      <span style={{ color: COLORS.white }}>{l2b}</span>
                      {showCaret && (
                        <span
                          style={{
                            display: "inline-block",
                            width: 3,
                            height: 32,
                            verticalAlign: "text-bottom",
                            marginLeft: 2,
                            backgroundColor: COLORS.brandFill,
                            borderRadius: 2,
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Toolbar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: 22,
              }}
            >
              {/* Left Controls */}
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    border: `1px solid ${COLORS.lineStrongDark}`,
                    backgroundColor: COLORS.surfaceDarkAlt,
                    display: "grid",
                    placeItems: "center",
                    color: COLORS.mutedDark,
                    fontSize: 22,
                    fontWeight: 600,
                  }}
                >
                  +
                </div>
                {isAiMode && (
                  <div
                    style={{
                      height: 38,
                      padding: "0 14px",
                      borderRadius: 10,
                      border: `1px solid ${COLORS.lineStrongDark}`,
                      backgroundColor: COLORS.surfaceDarkAlt,
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      color: COLORS.inkDark,
                      fontSize: 15,
                      fontWeight: 600,
                    }}
                  >
                    <span>24 Template ⌄</span>
                  </div>
                )}
                <div
                  style={{
                    height: 38,
                    padding: "0 14px",
                    borderRadius: 10,
                    border: `1px solid ${COLORS.lineStrongDark}`,
                    backgroundColor: COLORS.surfaceDarkAlt,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    color: COLORS.mutedDark,
                    fontSize: 15,
                    fontWeight: 600,
                  }}
                >
                  <span>Bank Soal</span>
                </div>
              </div>

              {/* Right Controls */}
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                {/* Pattern #3: Flat No-Gradient Wipe on Gemini AI */}
                <div
                  style={{
                    position: "relative",
                    fontSize: 17,
                    fontWeight: 700,
                    letterSpacing: "-0.2px",
                  }}
                >
                  <span style={{ color: geminiBaseColor }}>Gemini AI</span>
                  <span
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      color: COLORS.white,
                      clipPath: `inset(0 ${wipeRightPct}% 0 0)`,
                      whiteSpace: "nowrap",
                    }}
                  >
                    Gemini AI
                  </span>
                </div>

                {/* Mic SVG */}
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <rect
                    x="9"
                    y="3"
                    width="6"
                    height="11"
                    rx="3"
                    stroke={COLORS.mutedDark}
                    strokeWidth="2"
                  />
                  <path
                    d="M5 11C5 14.866 8.13401 18 12 18C15.866 18 19 14.866 19 11M12 18V21"
                    stroke={COLORS.mutedDark}
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>

                {/* Submit / Action Circle */}
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 999,
                    backgroundColor: hasTyped
                      ? submitBg
                      : isAiMode
                        ? COLORS.lineDark
                        : COLORS.brand,
                    display: "grid",
                    placeItems: "center",
                    scale: `${submitScale}`,
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 19V5M12 5L6 11M12 5L18 11"
                      stroke={COLORS.white}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>
            </div>

            {/* Skills Autocomplete Dropdown (Shot 02, f=146..192) */}
            {showDropdown && (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: "calc(100% + 12px)",
                  width: 560,
                  padding: "12px",
                  borderRadius: 14,
                  backgroundColor: COLORS.surfaceDarkAlt,
                  border: `1px solid ${COLORS.lineStrongDark}`,
                  zIndex: 20,
                }}
              >
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: COLORS.mutedDark,
                    padding: "2px 10px 8px",
                  }}
                >
                  MCP &amp; Skills
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 12px",
                    borderRadius: 10,
                    backgroundColor: COLORS.lineDark,
                    border: `1px solid ${COLORS.brand}`,
                  }}
                >
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 6,
                      backgroundColor: COLORS.brand,
                      color: COLORS.white,
                      fontFamily: FONT_MONO,
                      fontSize: 11,
                      fontWeight: 700,
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    MCP
                  </div>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                    <span
                      style={{
                        fontSize: 17,
                        fontWeight: 700,
                        color: COLORS.white,
                      }}
                    >
                      ulanganku-mcp
                    </span>
                    <span
                      style={{
                        fontSize: 14,
                        color: COLORS.mutedDark,
                      }}
                    >
                      Buat, terbitkan &amp; kelola soal
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mode Toggle Pill (Manual | AI + MCP) */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 716,
              display: "flex",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                position: "relative",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                width: 268,
                padding: 5,
                borderRadius: 999,
                backgroundColor: COLORS.surfaceDark,
                border: `1px solid ${COLORS.lineStrongDark}`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: 5,
                  top: 5,
                  width: 129,
                  height: 40,
                  borderRadius: 999,
                  backgroundColor: COLORS.brand,
                  translate: `${pillSlide * 129}px 0px`,
                }}
              />
              <div
                style={{
                  position: "relative",
                  height: 40,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 16,
                  fontWeight: 700,
                  color: !isAiMode ? COLORS.white : COLORS.mutedDark,
                }}
              >
                Manual
              </div>
              <div
                style={{
                  position: "relative",
                  height: 40,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 16,
                  fontWeight: 700,
                  color: isAiMode ? COLORS.white : COLORS.mutedDark,
                }}
              >
                AI + MCP
              </div>
            </div>
          </div>

          {/* Bottom Disclaimer */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 52,
              textAlign: "center",
              fontSize: 16,
              fontWeight: 600,
              color: COLORS.dimDark,
            }}
          >
            Tanpa login murid · Timer tervalidasi server · Penilaian AI otomatis
          </div>

          {/* Desktop Cursor */}
          {cursorVisible && (
            <Cursor
              x={cursorX}
              y={cursorY}
              mode={cursorMode}
              scale={cursorScale}
            />
          )}
        </div>
      </div>
    </div>
  );
};
