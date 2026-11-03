import type { ITheme } from "@xterm/xterm";

export type TerminalThemeName = "dark" | "dracula" | "matrix" | "light";

export const TERMINAL_THEMES: Record<TerminalThemeName, { label:string; xterm:ITheme & { background:string } }> = {
  dark: { label: "Dark", xterm: { background: "#060b14", foreground: "#cfe3ff", cursor: "#6ea8fe", selectionBackground: "#26405f" } },
  dracula: {
    label: "Dracula",
    xterm: {
      background: "#282a36", foreground: "#f8f8f2", cursor: "#f8f8f2", selectionBackground: "#44475a",
      black: "#21222c", red: "#ff5555", green: "#50fa7b", yellow: "#f1fa8c", blue: "#bd93f9", magenta: "#ff79c6", cyan: "#8be9fd", white: "#f8f8f2",
      brightBlack: "#6272a4", brightRed: "#ff6e6e", brightGreen: "#69ff94", brightYellow: "#ffffa5", brightBlue: "#d6acff", brightMagenta: "#ff92df", brightCyan: "#a4ffff", brightWhite: "#ffffff",
    },
  },
  matrix: { label: "Matrix", xterm: { background: "#000000", foreground: "#33ff66", cursor: "#33ff66", selectionBackground: "#0f3d1c", green: "#33ff66", brightGreen: "#7dff9c" } },
  light: {
    label: "Light",
    xterm: {
      background: "#fafafa", foreground: "#1f2328", cursor: "#1f2328", selectionBackground: "#c8d9f0",
      black: "#1f2328", red: "#cf222e", green: "#116329", yellow: "#4d2d00", blue: "#0969da", magenta: "#8250df", cyan: "#1b7c83", white: "#6e7781",
      brightBlack: "#57606a", brightWhite: "#8c959f",
    },
  },
};
