import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, FONT_MONO, FONT_SANS } from "../theme";

/* -------------------------------------------------------------------------- */
/* Shot 10: Tanpa Login Murid + Server Timer + Auto-Save (F0664–F0798, 135f)   */
/* -------------------------------------------------------------------------- */
export const Shot10NoLoginTimer: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const typedName = "Budi Santoso".slice(
    0,
    Math.floor(
      interpolate(frame, [14, 38], [0, 12], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    )
  );

  const started = frame >= 54;
  const btnScale =
    frame >= 46 && frame <= 52
      ? interpolate(frame, [46, 49, 52], [1, 0.94, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  const progressPct = started
    ? interpolate(frame, [54, 115], [14, 42], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      })
    : 0;

  const secondsLeft = started ? 59 - Math.floor((frame - 54) / 20) : 59;
  const timerText = `44:${String(Math.max(55, secondsLeft)).padStart(2, "0")}`;

  const trustChips = [
    "Sesederhana Google Form",
    "Timer Validasi Server",
    "Auto-Save & Pulihkan Sesi",
  ];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgDeep,
        fontFamily: FONT_SANS,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: COLORS.bgLight,
          opacity: fadeIn,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Minimalist Flat Browser Top Bar */}
        <div
          style={{
            height: 76,
            padding: "0 64px",
            backgroundColor: COLORS.surfaceLight,
            borderBottom: `1px solid ${COLORS.lineLight}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                padding: "8px 18px",
                borderRadius: 8,
                backgroundColor: COLORS.bgLight,
                border: `1px solid ${COLORS.lineStrongLight}`,
                fontFamily: FONT_MONO,
                fontSize: 20,
                fontWeight: 700,
                color: COLORS.inkLight,
              }}
            >
              ulanganku.app/uts-ipa-8a
            </div>
            <div
              style={{
                padding: "7px 14px",
                borderRadius: 999,
                backgroundColor: COLORS.okSoftLight,
                border: `1px solid ${COLORS.okLineLight}`,
                color: COLORS.okLight,
                fontSize: 16,
                fontWeight: 800,
                letterSpacing: "0.4px",
              }}
            >
              TANPA LOGIN MURID
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 16px",
              borderRadius: 8,
              backgroundColor: COLORS.brandSoftLight,
              border: `1px solid ${COLORS.lineStrongLight}`,
              color: COLORS.brandTextLight,
              fontFamily: FONT_MONO,
              fontSize: 22,
              fontWeight: 700,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <span>Sisa Waktu {timerText}</span>
          </div>
        </div>

        {/* Main Student Card Area */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "40px 80px",
          }}
        >
          <div
            style={{
              width: 1120,
              padding: "44px 52px",
              borderRadius: 16,
              backgroundColor: COLORS.surfaceLight,
              border: `1px solid ${COLORS.lineStrongLight}`,
            }}
          >
            {!started ? (
              <div>
                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    letterSpacing: "0.9px",
                    color: COLORS.brandTextLight,
                  }}
                >
                  MULAI UJIAN LANGSUNG
                </div>
                <h2
                  style={{
                    margin: "8px 0 28px",
                    fontSize: 42,
                    fontWeight: 800,
                    letterSpacing: "-1px",
                    color: COLORS.inkLight,
                  }}
                >
                  UTS IPA &amp; Bahasa Jawa — Kelas 8A
                </h2>

                <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
                  <div
                    style={{
                      flex: 1,
                      height: 68,
                      padding: "0 22px",
                      borderRadius: 10,
                      border: `1.5px solid ${COLORS.brand}`,
                      backgroundColor: COLORS.surfaceLight,
                      display: "flex",
                      alignItems: "center",
                      fontSize: 26,
                      fontWeight: 700,
                      color: COLORS.inkLight,
                    }}
                  >
                    <span>{typedName || "Isi nama lengkap..."}</span>
                    {frame >= 12 && frame < 44 && (
                      <span
                        style={{
                          display: "inline-block",
                          width: 3,
                          height: 30,
                          marginLeft: 3,
                          backgroundColor: COLORS.brand,
                        }}
                      />
                    )}
                  </div>

                  <div
                    style={{
                      height: 68,
                      padding: "0 34px",
                      borderRadius: 10,
                      backgroundColor: COLORS.brand,
                      color: COLORS.white,
                      display: "grid",
                      placeItems: "center",
                      fontSize: 22,
                      fontWeight: 800,
                      scale: `${btnScale}`,
                    }}
                  >
                    Mulai Ulangan
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 14,
                  }}
                >
                  <span
                    style={{
                      fontSize: 18,
                      fontWeight: 800,
                      color: COLORS.mutedLight,
                    }}
                  >
                    Peserta: {typedName} · Soal 1 dari 40
                  </span>
                  <span
                    style={{
                      fontSize: 16,
                      fontWeight: 700,
                      color: COLORS.okLight,
                    }}
                  >
                    Tersimpan otomatis
                  </span>
                </div>

                {/* Flat Progress Bar */}
                <div
                  style={{
                    height: 10,
                    borderRadius: 999,
                    backgroundColor: COLORS.lineLight,
                    marginBottom: 28,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: "100%",
                      borderRadius: 999,
                      backgroundColor: COLORS.brand,
                    }}
                  />
                </div>

                <div
                  style={{
                    fontSize: 30,
                    fontWeight: 800,
                    lineHeight: 1.35,
                    color: COLORS.inkLight,
                    marginBottom: 22,
                  }}
                >
                  Perubahan wujud zat dari padat langsung menjadi gas disebut...
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 14,
                  }}
                >
                  {[
                    { key: "A", text: "Membeku", selected: false },
                    { key: "B", text: "Menyublim", selected: frame >= 76 },
                    { key: "C", text: "Mengembun", selected: false },
                    { key: "D", text: "Mengkristal", selected: false },
                  ].map((opt) => (
                    <div
                      key={opt.key}
                      style={{
                        padding: "16px 20px",
                        borderRadius: 10,
                        border: `1.5px solid ${
                          opt.selected ? COLORS.brand : COLORS.lineStrongLight
                        }`,
                        backgroundColor: opt.selected
                          ? COLORS.brandSoftLight
                          : COLORS.surfaceLight,
                        display: "flex",
                        alignItems: "center",
                        gap: 14,
                        fontSize: 22,
                        fontWeight: 700,
                        color: opt.selected
                          ? COLORS.brandTextLight
                          : COLORS.inkLight,
                      }}
                    >
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          backgroundColor: opt.selected
                            ? COLORS.brand
                            : COLORS.bgLight,
                          color: opt.selected
                            ? COLORS.white
                            : COLORS.mutedLight,
                          display: "grid",
                          placeItems: "center",
                          fontSize: 16,
                          fontWeight: 800,
                        }}
                      >
                        {opt.key}
                      </span>
                      <span>{opt.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3 Bottom Trust Chips */}
          <div
            style={{
              display: "flex",
              gap: 18,
              marginTop: 32,
            }}
          >
            {trustChips.map((chip, idx) => {
              const start = 66 + idx * 10;
              const s = spring({
                frame: Math.max(0, frame - start),
                fps,
                config: { damping: 200 },
              });
              const chipOpacity = frame >= start ? s : 0;
              return (
                <div
                  key={chip}
                  style={{
                    padding: "12px 22px",
                    borderRadius: 10,
                    backgroundColor: COLORS.surfaceLight,
                    border: `1px solid ${COLORS.lineStrongLight}`,
                    fontSize: 20,
                    fontWeight: 700,
                    color: COLORS.inkLight,
                    opacity: chipOpacity,
                    translate: `0px ${(1 - s) * 18}px`,
                  }}
                >
                  {chip}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 11: 9 Format Jawaban (F0799–F0874, 76f)                                */
/* -------------------------------------------------------------------------- */
const FORMAT_ITEMS = [
  "Pilihan Ganda",
  "PG Kompleks",
  "Benar / Salah",
  "Jawaban Singkat",
  "Isian Rumpang",
  "Numerik & Pecahan",
  "Menjodohkan",
  "Mengurutkan",
  "Uraian (Essay)",
];

export const Shot11NineFormats: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const numPop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 180 },
  });

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.brand,
        fontFamily: FONT_SANS,
        display: "grid",
        gridTemplateColumns: "0.75fr 1.25fr",
        alignItems: "center",
        padding: "80px 100px",
        gap: 64,
      }}
    >
      {/* Left Giant 9 */}
      <div style={{ color: COLORS.white }}>
        <div
          style={{
            fontSize: 260,
            fontWeight: 800,
            lineHeight: 0.9,
            letterSpacing: "-10px",
            scale: `${interpolate(numPop, [0, 1], [0.78, 1])}`,
          }}
        >
          9
        </div>
        <div
          style={{
            marginTop: 18,
            fontSize: 48,
            fontWeight: 800,
            letterSpacing: "-1.2px",
            color: COLORS.brandSoftLight,
          }}
        >
          FORMAT JAWABAN
        </div>
        <div
          style={{
            marginTop: 12,
            fontSize: 26,
            fontWeight: 600,
            color: COLORS.white,
          }}
        >
          Lebih lengkap dari formulir biasa.
        </div>
      </div>

      {/* Right 3x3 Flat Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 18,
        }}
      >
        {FORMAT_ITEMS.map((item, idx) => {
          const start = 4 + idx * 4;
          const p = spring({
            frame: Math.max(0, frame - start),
            fps,
            config: { damping: 200 },
          });
          return (
            <div
              key={item}
              style={{
                height: 152,
                padding: "22px",
                borderRadius: 12,
                backgroundColor: COLORS.surfaceLight,
                border: `1.5px solid ${COLORS.brandFill}`,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: frame >= start ? p : 0,
                scale: `${interpolate(p, [0, 1], [0.9, 1])}`,
              }}
            >
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 16,
                  fontWeight: 700,
                  color: COLORS.brandTextLight,
                }}
              >
                0{idx + 1}
              </span>
              <span
                style={{
                  fontSize: 24,
                  fontWeight: 800,
                  lineHeight: 1.2,
                  color: COLORS.inkLight,
                }}
              >
                {item}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 12: Konten Kaya, Pecahan Vertikal, Tabel & Aksara Jawa (F0875–F0993)   */
/* -------------------------------------------------------------------------- */
const JAVA_KEYS = [
  "ꦲ",
  "ꦤ",
  "ꦕ",
  "ꦫ",
  "ꦏ",
  "ꦢ",
  "ꦠ",
  "ꦱ",
  "ꦮ",
  "ꦭ",
  "ꦥ",
  "ꦝ",
  "ꦗ",
  "ꦪ",
  "ꦚ",
];
const JAVA_TEXT = "ꦲꦏ꧀ꦱꦫ ꦗꦮ";

export const Shot12RichContentJavanese: React.FC = () => {
  const frame = useCurrentFrame();

  const charCount = Math.floor(
    interpolate(frame, [16, 86], [0, JAVA_TEXT.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    })
  );
  const typedJava = JAVA_TEXT.slice(0, charCount);
  const activeKeyIdx = Math.floor(frame / 7) % JAVA_KEYS.length;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgLight,
        fontFamily: FONT_SANS,
        padding: "76px 90px",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 36,
        alignItems: "stretch",
      }}
    >
      {/* Left Panel: Konten Kaya + Pecahan Vertikal + Tabel Markdown */}
      <div
        style={{
          padding: "38px",
          borderRadius: 16,
          backgroundColor: COLORS.surfaceLight,
          border: `1px solid ${COLORS.lineStrongLight}`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div
            style={{
              display: "inline-block",
              padding: "6px 14px",
              borderRadius: 8,
              backgroundColor: COLORS.brandSoftLight,
              color: COLORS.brandTextLight,
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: "0.6px",
            }}
          >
            KONTEN KAYA · PECAHAN &amp; TABEL MARKDOWN
          </div>

          {/* Vertical Fraction Display */}
          <div
            style={{
              marginTop: 26,
              padding: "24px 28px",
              borderRadius: 12,
              backgroundColor: COLORS.bgLight,
              border: `1px solid ${COLORS.lineLight}`,
              display: "flex",
              alignItems: "center",
              gap: 22,
              fontSize: 38,
              fontWeight: 800,
              color: COLORS.inkLight,
            }}
          >
            <span>Hitung hasil:</span>
            <div
              style={{
                display: "inline-flex",
                flexDirection: "column",
                alignItems: "center",
                lineHeight: 1.05,
              }}
            >
              <span>3</span>
              <span
                style={{
                  width: 34,
                  height: 3,
                  backgroundColor: COLORS.inkLight,
                  margin: "4px 0",
                }}
              />
              <span>4</span>
            </div>
            <span>+</span>
            <div
              style={{
                display: "inline-flex",
                flexDirection: "column",
                alignItems: "center",
                lineHeight: 1.05,
              }}
            >
              <span>2</span>
              <span
                style={{
                  width: 34,
                  height: 3,
                  backgroundColor: COLORS.inkLight,
                  margin: "4px 0",
                }}
              />
              <span>5</span>
            </div>
            <span>=</span>
            <span
              style={{
                padding: "4px 16px",
                borderRadius: 8,
                border: `2px solid ${COLORS.brand}`,
                color: COLORS.brandTextLight,
              }}
            >
              ?
            </span>
          </div>

          {/* Flat Markdown Table */}
          <div
            style={{
              marginTop: 24,
              borderRadius: 10,
              border: `1px solid ${COLORS.lineStrongLight}`,
              overflow: "hidden",
            }}
          >
            {[
              ["Zat", "Rumus", "Wujud", true],
              ["Air", "H₂O", "Cair", false],
              ["Hidrogen", "H₂", "Gas", false],
            ].map(([c1, c2, c3, isHead]) => (
              <div
                key={String(c1)}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr",
                  padding: "14px 20px",
                  backgroundColor: isHead
                    ? COLORS.bgLight
                    : COLORS.surfaceLight,
                  borderTop: isHead ? "none" : `1px solid ${COLORS.lineLight}`,
                  fontSize: 20,
                  fontWeight: isHead ? 800 : 600,
                  color: isHead ? COLORS.mutedLight : COLORS.inkLight,
                }}
              >
                <span>{c1}</span>
                <span style={{ fontFamily: FONT_MONO }}>{c2}</span>
                <span>{c3}</span>
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            fontSize: 20,
            fontWeight: 700,
            color: COLORS.mutedLight,
          }}
        >
          Mendukung soal cerita, gambar &amp; bobot 1–100 per soal.
        </div>
      </div>

      {/* Right Panel: Keyboard Aksara Jawa Otomatis */}
      <div
        style={{
          padding: "38px",
          borderRadius: 16,
          backgroundColor: COLORS.surfaceLight,
          border: `1px solid ${COLORS.lineStrongLight}`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div
            style={{
              display: "inline-block",
              padding: "6px 14px",
              borderRadius: 8,
              backgroundColor: COLORS.okSoftLight,
              color: COLORS.okLight,
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: "0.6px",
            }}
          >
            KEYBOARD AKSARA JAWA OTOMATIS
          </div>

          <h3
            style={{
              margin: "16px 0 20px",
              fontSize: 32,
              fontWeight: 800,
              color: COLORS.inkLight,
            }}
          >
            Aktif otomatis saat soal berbahasa Jawa
          </h3>

          {/* Live Javanese Input Box */}
          <div
            style={{
              height: 86,
              padding: "0 24px",
              borderRadius: 12,
              border: `2px solid ${COLORS.brand}`,
              backgroundColor: COLORS.bgLight,
              display: "flex",
              alignItems: "center",
              fontFamily:
                '"Noto Sans Javanese", "Javanese Text", "Manrope", sans-serif',
              fontSize: 38,
              fontWeight: 700,
              color: COLORS.inkLight,
            }}
          >
            <span>{typedJava}</span>
            <span
              style={{
                display: "inline-block",
                width: 3,
                height: 40,
                marginLeft: 6,
                backgroundColor: COLORS.brand,
              }}
            />
          </div>

          {/* Flat Key Grid */}
          <div
            style={{
              marginTop: 22,
              display: "grid",
              gridTemplateColumns: "repeat(5, 1fr)",
              gap: 12,
            }}
          >
            {JAVA_KEYS.map((k, idx) => {
              const active = idx === activeKeyIdx && frame >= 14;
              return (
                <div
                  key={k}
                  style={{
                    height: 82,
                    borderRadius: 10,
                    backgroundColor: active
                      ? COLORS.brand
                      : COLORS.surfaceLight,
                    border: `1.5px solid ${
                      active ? COLORS.brand : COLORS.lineStrongLight
                    }`,
                    display: "grid",
                    placeItems: "center",
                    fontFamily:
                      '"Noto Sans Javanese", "Javanese Text", "Manrope", sans-serif',
                    fontSize: 34,
                    fontWeight: 700,
                    color: active ? COLORS.white : COLORS.inkLight,
                  }}
                >
                  {k}
                </div>
              );
            })}
          </div>
        </div>

        <div
          style={{
            fontSize: 20,
            fontWeight: 700,
            color: COLORS.mutedLight,
          }}
        >
          Validasi matematis &amp; normalisasi teks otomatis di server.
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 13: Eskalasi Cepat 3-Beat (F0994–F1026, 33f)                           */
/* -------------------------------------------------------------------------- */
export const Shot13RapidEscalation: React.FC = () => {
  const frame = useCurrentFrame();

  const beat = frame < 11 ? 0 : frame < 22 ? 1 : 2;
  const localF = frame - beat * 11;
  const beatScale = interpolate(localF, [0, 5], [0.9, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  const slides = [
    {
      accent: COLORS.brandFill,
      headline: "24 TEMPLATE",
      sub: "Siap Pakai · Katalog Publik & Pribadi",
    },
    {
      accent: COLORS.okDark,
      headline: "200 SOAL / BATCH",
      sub: "Generator AI · Kunci A/B/C/D Seimbang",
    },
    {
      accent: COLORS.white,
      headline: "REMOTE & LOCAL MCP",
      sub: "ChatGPT · Claude · Cursor · Antigravity",
    },
  ];
  const curr = slides[beat];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgDark,
        fontFamily: FONT_SANS,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 100px",
      }}
    >
      <div style={{ textAlign: "center", scale: `${beatScale}` }}>
        <div
          style={{
            fontSize: 128,
            fontWeight: 800,
            letterSpacing: "-4px",
            lineHeight: 1,
            color: curr.accent,
          }}
        >
          {curr.headline}
        </div>
        <div
          style={{
            marginTop: 24,
            fontSize: 38,
            fontWeight: 600,
            color: COLORS.mutedDark,
          }}
        >
          {curr.sub}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 14: Penilaian AI + Koreksi Manual + Ulasan Soal Salah (F1027–F1143)    */
/* -------------------------------------------------------------------------- */
export const Shot14AIGradingReview: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const graded = frame >= 24;
  const gradePop = spring({
    frame: Math.max(0, frame - 24),
    fps,
    config: { damping: 18, stiffness: 200 },
  });

  const bottomChips = [
    "Acak Urutan Soal",
    "Boleh Mengulang (Maks 2×)",
    "Kunci Soal Terkunci Saat Mulai",
  ];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgLight,
        fontFamily: FONT_SANS,
        padding: "70px 90px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 36,
          flex: 1,
        }}
      >
        {/* Left Card: AI Grading + Koreksi Manual */}
        <div
          style={{
            padding: "38px",
            borderRadius: 16,
            backgroundColor: COLORS.surfaceLight,
            border: `1px solid ${COLORS.lineStrongLight}`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div
              style={{
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: "0.8px",
                color: COLORS.brandTextLight,
              }}
            >
              PENILAIAN AI + KOREKSI MANUAL
            </div>
            <h3
              style={{
                margin: "10px 0 22px",
                fontSize: 34,
                fontWeight: 800,
                color: COLORS.inkLight,
              }}
            >
              Isian &amp; Uraian dinilai berbasis rubrik
            </h3>

            <div
              style={{
                padding: "22px",
                borderRadius: 12,
                backgroundColor: COLORS.bgLight,
                border: `1px solid ${COLORS.lineLight}`,
                fontSize: 21,
                lineHeight: 1.55,
                color: COLORS.inkLight,
                fontWeight: 600,
              }}
            >
              &ldquo;Fotosintesis mengubah air dan CO₂ menjadi glukosa dan
              oksigen menggunakan energi cahaya matahari di kloroplas.&rdquo;
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 20,
              borderTop: `1px solid ${COLORS.lineLight}`,
            }}
          >
            <div
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                backgroundColor: graded
                  ? COLORS.okSoftLight
                  : COLORS.brandSoftLight,
                border: `1px solid ${
                  graded ? COLORS.okLineLight : COLORS.lineStrongLight
                }`,
                color: graded ? COLORS.okLight : COLORS.brandTextLight,
                fontSize: 20,
                fontWeight: 800,
                scale: graded ? `${interpolate(gradePop, [0, 1], [0.88, 1])}` : "1",
              }}
            >
              {graded
                ? "Terkoreksi Gemini AI · Skor 18/20"
                : "Menilai rubrik via Gemini AI..."}
            </div>
            <span
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: COLORS.mutedLight,
              }}
            >
              Bisa diubah guru
            </span>
          </div>
        </div>

        {/* Right Card: Lihat Soal yang Salah */}
        <div
          style={{
            padding: "38px",
            borderRadius: 16,
            backgroundColor: COLORS.surfaceLight,
            border: `1px solid ${COLORS.lineStrongLight}`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div
              style={{
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: "0.8px",
                color: COLORS.badLight,
              }}
            >
              ULASAN SOAL SALAH SETELAH SELESAI
            </div>
            <h3
              style={{
                margin: "10px 0 22px",
                fontSize: 34,
                fontWeight: 800,
                color: COLORS.inkLight,
              }}
            >
              Pembahasan jelas tanpa bocor kunci
            </h3>

            {/* Student Wrong Answer */}
            <div
              style={{
                padding: "16px 20px",
                borderRadius: 10,
                backgroundColor: COLORS.badSoftLight,
                border: `1px solid ${COLORS.badLineLight}`,
                color: COLORS.badLight,
                fontSize: 22,
                fontWeight: 800,
                marginBottom: 14,
              }}
            >
              Jawaban Murid: Oksigen (O₂)
            </div>

            {/* Correct Answer */}
            <div
              style={{
                padding: "16px 20px",
                borderRadius: 10,
                backgroundColor: COLORS.okSoftLight,
                border: `1px solid ${COLORS.okLineLight}`,
                color: COLORS.okLight,
                fontSize: 22,
                fontWeight: 800,
                marginBottom: 14,
              }}
            >
              Jawaban Benar: Karbon Dioksida (CO₂)
            </div>

            {/* Explanation */}
            <div
              style={{
                padding: "16px 20px",
                borderRadius: 10,
                backgroundColor: COLORS.brandSoftLight,
                border: `1px solid ${COLORS.lineStrongLight}`,
                color: COLORS.brandTextLight,
                fontSize: 19,
                fontWeight: 700,
                lineHeight: 1.45,
              }}
            >
              Penjelasan: Stomata menyerap CO₂ sebagai bahan utama reaksi gelap.
            </div>
          </div>

          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: COLORS.mutedLight,
            }}
          >
            Hanya soal salah yang diulas · Skor tersimpan rapi
          </div>
        </div>
      </div>

      {/* Bottom Settings Chips */}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 18,
          marginTop: 28,
        }}
      >
        {bottomChips.map((chip, idx) => {
          const start = 50 + idx * 12;
          const p = spring({
            frame: Math.max(0, frame - start),
            fps,
            config: { damping: 200 },
          });
          return (
            <div
              key={chip}
              style={{
                padding: "12px 24px",
                borderRadius: 10,
                backgroundColor: COLORS.surfaceLight,
                border: `1px solid ${COLORS.lineStrongLight}`,
                fontSize: 20,
                fontWeight: 800,
                color: COLORS.inkLight,
                opacity: frame >= start ? p : 0,
                translate: `0px ${(1 - p) * 16}px`,
              }}
            >
              {chip}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 15: Live Monitoring Burst (F1144–F1186, 43f — impact at f=27 / F1171)  */
/* -------------------------------------------------------------------------- */
export const Shot15LiveMonitoringBurst: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const isImpact = frame >= 27;
  const impactPop = spring({
    frame: Math.max(0, frame - 27),
    fps,
    config: { damping: 14, stiffness: 220 },
  });

  const finishedCount = isImpact
    ? 32
    : Math.floor(
        interpolate(frame, [0, 26], [24, 31], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      );
  const activeCount = 32 - finishedCount;

  const bars = [20, 35, 55, 82, 95, 64];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.bgDark,
        fontFamily: FONT_SANS,
        padding: "72px 100px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      {/* Top Status Banner */}
      <div
        style={{
          padding: "20px 28px",
          borderRadius: 14,
          backgroundColor: isImpact ? COLORS.okDark : COLORS.surfaceDark,
          border: `1px solid ${
            isImpact ? COLORS.okDark : COLORS.lineStrongDark
          }`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          scale: isImpact
            ? `${interpolate(impactPop, [0, 1], [0.96, 1])}`
            : "1",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: 999,
              backgroundColor: isImpact ? COLORS.bgDark : COLORS.okDark,
            }}
          />
          <span
            style={{
              fontSize: 26,
              fontWeight: 800,
              letterSpacing: "0.4px",
              color: isImpact ? COLORS.bgDark : COLORS.white,
            }}
          >
            {isImpact
              ? "SEMUA SELESAI · RATA-RATA KELAS 86,4"
              : "LIVE MONITORING · KELAS 8A (32 PESERTA)"}
          </span>
        </div>

        <div
          style={{
            padding: "6px 14px",
            borderRadius: 8,
            backgroundColor: isImpact ? COLORS.bgDark : COLORS.surfaceDarkAlt,
            color: isImpact ? COLORS.okDark : COLORS.badDark,
            fontSize: 18,
            fontWeight: 800,
          }}
        >
          Soal Tersulit: No. 14
        </div>
      </div>

      {/* 3 Big Counters */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 24,
        }}
      >
        {[
          {
            label: "Sedang Mengerjakan",
            val: `${activeCount}`,
            color: COLORS.brandTextDark,
          },
          { label: "Terputus", val: "0", color: COLORS.mutedDark },
          {
            label: "Selesai",
            val: `${finishedCount} / 32`,
            color: COLORS.okDark,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            style={{
              padding: "28px 32px",
              borderRadius: 14,
              backgroundColor: COLORS.surfaceDark,
              border: `1px solid ${COLORS.lineStrongDark}`,
            }}
          >
            <div
              style={{
                fontSize: 20,
                fontWeight: 700,
                color: COLORS.mutedDark,
              }}
            >
              {stat.label}
            </div>
            <div
              style={{
                marginTop: 8,
                fontSize: 64,
                fontWeight: 800,
                fontVariantNumeric: "tabular-nums",
                color: stat.color,
              }}
            >
              {stat.val}
            </div>
          </div>
        ))}
      </div>

      {/* Flat Distribusi Nilai Bars */}
      <div
        style={{
          padding: "28px 34px",
          borderRadius: 14,
          backgroundColor: COLORS.surfaceDark,
          border: `1px solid ${COLORS.lineStrongDark}`,
        }}
      >
        <div
          style={{
            fontSize: 20,
            fontWeight: 800,
            color: COLORS.inkDark,
            marginBottom: 22,
          }}
        >
          Distribusi Nilai Kelas
        </div>
        <div
          style={{
            height: 220,
            display: "grid",
            gridTemplateColumns: "repeat(6, 1fr)",
            gap: 20,
            alignItems: "end",
          }}
        >
          {bars.map((pct, i) => {
            const h = interpolate(frame, [0, 22], [18, pct], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.cubic),
            });
            return (
              <div
                key={i}
                style={{
                  height: `${h}%`,
                  borderRadius: 8,
                  backgroundColor:
                    i >= 4
                      ? COLORS.okDark
                      : i >= 2
                        ? COLORS.brandFill
                        : COLORS.lineStrongDark,
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Shot 16: Punchline + Branding PRO (F1187–F1227, 41f)                        */
/* -------------------------------------------------------------------------- */
export const Shot16ProPunchline: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const line2Spring = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 18, stiffness: 180 },
  });

  const tags = [
    "Mode Preview Interaktif",
    "Banner & Warna Aksen",
    "Logo Sekolah (PRO)",
  ];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: COLORS.surfaceLight,
        fontFamily: FONT_SANS,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 100px",
      }}
    >
      {/* Top PRO Chips */}
      <div style={{ display: "flex", gap: 14, marginBottom: 44 }}>
        {tags.map((tag) => (
          <div
            key={tag}
            style={{
              padding: "10px 20px",
              borderRadius: 999,
              backgroundColor: COLORS.brandSoftLight,
              border: `1px solid ${COLORS.lineStrongLight}`,
              color: COLORS.brandTextLight,
              fontSize: 20,
              fontWeight: 800,
            }}
          >
            {tag}
          </div>
        ))}
      </div>

      {/* 2-Line Giant Punchline */}
      <div style={{ textAlign: "center" }}>
        <div
          style={{
            fontSize: 92,
            fontWeight: 800,
            letterSpacing: "-2.8px",
            lineHeight: 1.08,
            color: COLORS.inkLight,
          }}
        >
          Sesederhana Form.
        </div>
        <div
          style={{
            marginTop: 8,
            fontSize: 92,
            fontWeight: 800,
            letterSpacing: "-2.8px",
            lineHeight: 1.08,
            color: COLORS.brand,
            opacity: frame >= 10 ? line2Spring : 0,
            translate: `0px ${(1 - line2Spring) * 32}px`,
          }}
        >
          Sehebat Platform Ujian.
        </div>
      </div>
    </div>
  );
};
