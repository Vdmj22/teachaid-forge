import { AlignLeft, AlignCenter, AlignRight, Bold, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QUESTION_FONTS, type QuestionLayout } from "@/lib/slide-layout";

export function QuestionLayoutToolbar({ value, onChange, onReset, onApplyAll }: {
  value: QuestionLayout;
  onChange: (patch: Partial<QuestionLayout>) => void;
  onReset: () => void;
  onApplyAll: () => void;
}) {
  const field = "h-8 rounded-md border border-input bg-card px-2 text-sm";
  return <div aria-label="Question font and position" className="mb-3 flex flex-wrap items-end gap-2 border-b border-border pb-3">
    <label className="grid gap-1 text-xs text-muted-foreground">Question font
      <select aria-label="Question font" className={field} value={value.font} onChange={(e) => onChange({ font: e.target.value })}>
        {QUESTION_FONTS.map((font) => <option key={font}>{font}</option>)}
      </select>
    </label>
    {([['fontSize', 'Size (pt)', 12, 60], ['x', 'Horizontal (%)', 0, 80], ['y', 'Vertical (%)', 10, 80], ['width', 'Width (%)', 15, 100 - value.x]] as const).map(([key, label, min, max]) =>
      <label key={key} className="grid gap-1 text-xs text-muted-foreground">{label}
        <input aria-label={label} type="number" min={min} max={max} className={field + " w-24"} value={value[key]} onChange={(e) => { if (e.target.value !== "") onChange({ [key]: Number(e.target.value) }); }} />
      </label>)}
    <div className="flex gap-1" role="group" aria-label="Question alignment">
      {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) =>
        <Button key={align} variant={value.align === align ? "secondary" : "ghost"} size="icon" title={`Align ${align}`} aria-label={`Align ${align}`} aria-pressed={value.align === align} onClick={() => onChange({ align })}><Icon /></Button>)}
      <Button variant={value.bold ? "secondary" : "ghost"} size="icon" title="Bold question" aria-label="Bold question" aria-pressed={value.bold} onClick={() => onChange({ bold: !value.bold })}><Bold /></Button>
      <Button variant="ghost" size="icon" title="Reset question layout" aria-label="Reset question layout" onClick={onReset}><RotateCcw /></Button>
    </div>
    <Button variant="outline" size="sm" onClick={onApplyAll}>Apply to all slides</Button>
  </div>;
}