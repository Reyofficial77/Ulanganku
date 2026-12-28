import React from "react";
import { COLORS } from "../theme";

export type CursorMode = "arrow" | "pointer" | "ibeam";

type CursorProps = {
  readonly x: number;
  readonly y: number;
  readonly mode?: CursorMode;
  readonly scale?: number;
  readonly opacity?: number;
};

export const Cursor: React.FC<CursorProps> = ({
  x,
  y,
  mode = "arrow",
  scale = 1,
  opacity = 1,
}) => {
  if (opacity <= 0.01) {
    return null;
  }

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        translate: `${x}px ${y}px`,
        scale: `${scale}`,
        opacity,
        pointerEvents: "none",
        zIndex: 50,
      }}
    >
      {mode === "arrow" && (
        <svg width="28" height="32" viewBox="0 0 28 32" fill="none">
          <path
            d="M3 2L3 25L9.5 19.5L14.5 29L18.5 27L13.5 17.5L22 17.5L3 2Z"
            fill={COLORS.bgDeep}
            stroke={COLORS.white}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {mode === "pointer" && (
        <svg
          width="30"
          height="34"
          viewBox="0 0 30 34"
          fill="none"
          style={{ translate: "-8px -2px" }}
        >
          <path
            d="M11 3C11 1.9 11.9 1 13 1C14.1 1 15 1.9 15 3V13H17.5C18.6 13 19.5 13.9 19.5 15V13.5C19.5 12.4 20.4 11.5 21.5 11.5C22.6 11.5 23.5 12.4 23.5 13.5V15.5C23.5 14.4 24.4 13.5 25.5 13.5C26.6 13.5 27.5 14.4 27.5 15.5V23C27.5 27.9 23.5 32 18.5 32H14C11.2 32 8.7 30.5 7.4 28.2L3.5 21.5C2.9 20.5 3.3 19.2 4.3 18.6C5.3 18 6.6 18.4 7.2 19.4L11 24.5V3Z"
            fill={COLORS.white}
            stroke={COLORS.bgDeep}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {mode === "ibeam" && (
        <svg
          width="18"
          height="28"
          viewBox="0 0 18 28"
          fill="none"
          style={{ translate: "-9px -14px" }}
        >
          <path
            d="M4 3H14M4 25H14M9 3V25"
            stroke={COLORS.white}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
};
