import { SLIDE_THEMES, type SlideThemeId } from "./slide-themes";

export const QUESTION_FONTS = ["Cambria", "Arial", "Calibri", "Georgia", "Times New Roman", "Verdana"] as const;
export interface QuestionLayout {
  font: string;
  fontSize: number;
  x: number;
  y: number;
  width: number;
  align: "left" | "center" | "right";
  bold: boolean;
  theme?: SlideThemeId | undefined;
}
export function questionLayout(value?: Partial<QuestionLayout>, hasDiagram = false): QuestionLayout {
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const x = clamp(value?.x ?? 4, 0, 80);
  const validTheme = SLIDE_THEMES.find((t) => t.id === value?.theme)?.id;
  return {
    font: QUESTION_FONTS.find((f) => f === value?.font) ?? "Cambria",
    fontSize: clamp(value?.fontSize ?? 26, 12, 60),
    x,
    y: clamp(value?.y ?? 12, 10, 80),
    width: clamp(value?.width ?? (hasDiagram ? 55 : 92), 15, 100 - x),
    align: value?.align === "center" || value?.align === "right" ? value.align : "left",
    bold: value?.bold ?? true,
    ...(validTheme ? { theme: validTheme } : {}),
  };
}