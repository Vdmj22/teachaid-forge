/** Convert LaTeX math into clean, editable Unicode text (for PowerPoint export). */

const SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η",
  theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π",
  rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  times: "×", div: "÷", cdot: "·", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
  approx: "≈", equiv: "≡", sim: "∼", cong: "≅", propto: "∝", infty: "∞", to: "→", rightarrow: "→",
  leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", iff: "⇔", implies: "⇒",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", supset: "⊃", cup: "∪", cap: "∩", emptyset: "∅",
  varnothing: "∅", forall: "∀", exists: "∃", angle: "∠", triangle: "△", perp: "⊥", parallel: "∥",
  degree: "°", circ: "°", therefore: "∴", because: "∵", sum: "∑", prod: "∏", int: "∫", partial: "∂",
  nabla: "∇", ldots: "…", cdots: "⋯", dots: "…", prime: "′", neg: "¬", land: "∧", lor: "∨",
  quad: "  ", qquad: "    ", ",": " ", ";": " ", ":": " ", "!": "", " ": " ", "%": "%", "{": "{", "}": "}",
  "$": "$", "#": "#", "&": "&", "_": "_", lbrace: "{", rbrace: "}", langle: "⟨", rangle: "⟩",
  vert: "|", mid: "|", lvert: "|", rvert: "|", backslash: "\\", sin: "sin", cos: "cos", tan: "tan",
  cot: "cot", sec: "sec", cosec: "cosec", csc: "csc", log: "log", ln: "ln", exp: "exp", lim: "lim",
  max: "max", min: "min", det: "det", hline: "", displaystyle: "", textstyle: "", left: "", right: "",
  big: "", Big: "", bigg: "", Bigg: "", limits: "", nolimits: "",
};

const SUP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", x: "ˣ", y: "ʸ", a: "ᵃ", b: "ᵇ",
  c: "ᶜ", d: "ᵈ", e: "ᵉ", k: "ᵏ", m: "ᵐ", r: "ʳ", t: "ᵗ", "°": "°", "′": "′", T: "ᵀ",
};
const SUB: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", i: "ᵢ", n: "ₙ", r: "ᵣ", x: "ₓ",
  k: "ₖ", m: "ₘ", o: "ₒ", p: "ₚ", s: "ₛ", t: "ₜ", j: "ⱼ",
};

function script(text: string, map: Record<string, string>, mark: string) {
  const chars = [...text];
  if (chars.every((c) => map[c])) return chars.map((c) => map[c]).join("");
  return `${mark}(${text})`;
}

/** Read a {group} or single token starting at index i. */
function readArg(s: string, i: number): [string, number] {
  while (s[i] === " ") i++;
  if (s[i] === "{") {
    let depth = 1;
    let j = i + 1;
    while (j < s.length && depth) {
      if (s[j] === "\\") { j += 2; continue; }
      if (s[j] === "{") depth++;
      else if (s[j] === "}") depth--;
      j++;
    }
    return [s.slice(i + 1, j - 1), j];
  }
  if (s[i] === "\\") {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [s[i] ?? "", i + 1];
}

function wrap(t: string) {
  return /^[\w.′αβγδθπ]+$/u.test(t) ? t : `(${t})`;
}

export function latexToUnicode(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i));
      const name = m ? m[1]! : "";
      i += m ? m[0].length : 1;
      if (["frac", "dfrac", "tfrac", "cfrac"].includes(name)) {
        const [a, j] = readArg(src, i);
        const [b, k] = readArg(src, j);
        i = k;
        out += `${wrap(latexToUnicode(a))}/${wrap(latexToUnicode(b))}`;
      } else if (name === "sqrt") {
        let n = "";
        if (src[i] === "[") { const e = src.indexOf("]", i); n = src.slice(i + 1, e); i = e + 1; }
        const [a, j] = readArg(src, i);
        i = j;
        const root = n === "3" ? "∛" : n === "4" ? "∜" : n ? `${script(n, SUP, "^")}√` : "√";
        out += root + wrap(latexToUnicode(a));
      } else if (name === "mathbb") {
        const [a, j] = readArg(src, i);
        i = j;
        const BB: Record<string, string> = { R: "ℝ", Z: "ℤ", N: "ℕ", Q: "ℚ", C: "ℂ", I: "𝕀", W: "𝕎" };
        out += [...a].map((c) => BB[c] ?? c).join("");
      } else if (["text", "mathrm", "textbf", "mathbf", "mathit", "textit", "operatorname", "mbox", "boldsymbol"].includes(name)) {
        const [a, j] = readArg(src, i);
        i = j;
        out += latexToUnicode(a);
      } else if (name === "overline" || name === "bar") {
        const [a, j] = readArg(src, i);
        i = j;
        out += [...latexToUnicode(a)].map((c) => c + "\u0305").join("");
      } else if (name === "vec" || name === "overrightarrow") {
        const [a, j] = readArg(src, i);
        i = j;
        out += latexToUnicode(a) + "\u20D7";
      } else if (name === "hat") {
        const [a, j] = readArg(src, i);
        i = j;
        out += latexToUnicode(a) + "\u0302";
      } else if (name === "binom") {
        const [a, j] = readArg(src, i);
        const [b, k] = readArg(src, j);
        i = k;
        out += `C(${latexToUnicode(a)}, ${latexToUnicode(b)})`;
      } else if (name === "begin") {
        const [env, j] = readArg(src, i);
        const endTag = `\\end{${env}}`;
        const e = src.indexOf(endTag, j);
        if (e === -1) { i = j; continue; }
        const body = src.slice(j, e);
        i = e + endTag.length;
        const rows = body.split(/\\\\/).map((r) => r.split("&").map((c) => latexToUnicode(c).trim()).filter((c, k, a) => c || k < a.length - 1)).filter((r) => r.some(Boolean));
        if (env === "cases") out += "{ " + rows.map((r) => r.join(" ")).join("; ") + " }";
        else {
          const [l, r] = env === "pmatrix" ? ["(", ")"] : env === "vmatrix" ? ["|", "|"] : ["[", "]"];
          out += l + rows.map((row) => row.join("  ")).join("; ") + r;
        }
      } else if (name === "end") {
        const [, j] = readArg(src, i);
        i = j;
      } else if (name === "\\") {
        out += "\n";
      } else {
        out += SYMBOLS[name] ?? name;
      }
    } else if (ch === "^" || ch === "_") {
      const [a, j] = readArg(src, i + 1);
      i = j;
      out += script(latexToUnicode(a), ch === "^" ? SUP : SUB, ch);
    } else if (ch === "{" || ch === "}") {
      i++;
    } else if (ch === "&") {
      out += "  ";
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out.replace(/ {3,}/g, "  ");
}

const BARE_LATEX_RE =
  /(^|[\s([={+\-*/,;:])\\(alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|times|div|cdot|pm|mp|leq|le|geq|ge|neq|ne|approx|equiv|sim|cong|propto|infty|to|rightarrow|leftarrow|Rightarrow|Leftarrow|Leftrightarrow|iff|implies|in|notin|subseteq|subset|supset|cup|cap|emptyset|varnothing|forall|exists|angle|triangle|perp|parallel|degree|circ|therefore|because|sum|prod|int|partial|nabla|ldots|cdots|dots|prime)\b/g;

/** Replace common bare LaTeX symbols that appear outside $...$ delimiters. */
export function replaceBareLatex(text: string): string {
  return text.replace(BARE_LATEX_RE, (_, prefix: string, name: string) => `${prefix}${SYMBOLS[name] ?? name}`);
}

/** Replace every $...$ / $$...$$ segment in mixed text with Unicode math, plus stray bare LaTeX symbols. */
export function mixedToPlain(text: string): string {
  const parts = text.split(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$]+?\$)/g);
  return parts
    .map((part) => {
      if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) return latexToUnicode(part.slice(2, -2));
      if (part.startsWith("\\[") && part.endsWith("\\]") && part.length > 4) return latexToUnicode(part.slice(2, -2));
      if (part.startsWith("\\(") && part.endsWith("\\)") && part.length > 4) return latexToUnicode(part.slice(2, -2));
      if (part.startsWith("$") && part.endsWith("$") && part.length > 2) return latexToUnicode(part.slice(1, -1));
      return replaceBareLatex(part);
    })
    .join("");
}
