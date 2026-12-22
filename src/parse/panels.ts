/** One diagram of several that are drawn side by side, with the caption shown under it. */
export interface Panel {
  source: string;
  caption: string;
  /** what stands between this panel and the one before: a symbol (×, ⊗, +, =), a cut line, or `into: words`, the fan-out from a step */
  joiner?: string;
  /** a step drawn before this panel (`---[step: words]`, a panel of no diagram of its own): a tall box of words, arrows in and out */
  step?: string;
  /** what goes into the step, each a labelled arrow from the panel before (`---[step: words | topology, impact parameters]`) */
  stepInputs?: string[];
}

/**
 * Split source text into panels. A line of three or more dashes starts a new panel, and
 * any text after the dashes is that panel's caption: `--- (b) with a loop`. Without
 * captions, panels are lettered (a), (b), (c). A joiner in brackets stands between this
 * panel and the one before: `---[x]` a times sign (two scatterings at once), `---[otimes]`,
 * `---[+]`, `---[=]`, or `---[cut]` a dashed cut line (an amplitude and its conjugate).
 * Joined panels are one figure, so they are not lettered.
 */
export function splitPanels(source: string): Panel[] {
  const panels: { lines: string[]; caption?: string; joiner?: string }[] = [{ lines: [] }];
  for (const line of source.split(/\r?\n/)) {
    const separator = /^\s*-{3,}\s*(?:\[([^\]]*)\])?\s*(.*?)\s*$/.exec(line);
    if (separator) panels.push({ lines: [], caption: separator[2] || undefined, joiner: separator[1]?.trim() || undefined });
    else panels[panels.length - 1].lines.push(line);
  }
  // (a step, `---[step: words]` with nothing under it, is no diagram: it rides on the panel after it)
  const used: (typeof panels[number] & { step?: string })[] = [];
  let step: string | undefined;
  for (const p of panels) {
    const stepWords = /^step\s*:\s*(.+)$/i.exec(p.joiner ?? "")?.[1];
    if (!p.lines.some((l) => l.trim() !== "")) { if (stepWords) step = stepWords.trim(); continue; }
    used.push({ ...p, ...(stepWords ? { joiner: undefined } : {}), ...(step || stepWords ? { step: step ?? stepWords!.trim() } : {}) });
    step = undefined;
  }
  const joined = used.some((p) => p.joiner || p.step);
  return used.map((p, i) => ({
    source: p.lines.join("\n"),
    caption: p.caption ?? (joined ? "" : `(${String.fromCharCode(97 + i)})`),
    joiner: i > 0 ? p.joiner : undefined,
    ...(p.step ? { step: p.step.split("|")[0].trim() } : {}),
    ...(p.step?.includes("|") ? { stepInputs: p.step.split("|")[1].split(",").map((x) => x.trim()).filter(Boolean) } : {}),
  }));
}

const JOINERS: Record<string, string> = { x: "×", times: "×", otimes: "⊗", "+": "+", "=": "=", "→": "→", to: "→" };
