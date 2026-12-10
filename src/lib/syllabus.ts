import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

/** One chapter in the syllabus master. `key` is a stable identifier stored on questions. */
export interface Chapter {
  key: string;
  board: string;
  classLevel: string;
  subject: string;
  session: string;
  number: number;
  name: string;
  topics: string[];
  custom?: boolean | undefined;
}

const SESSION = "2025-26";

/** Built-in syllabus, keyed by board → class → subject. Boards sharing a syllabus are aliased below. */
const RAW: Record<string, Record<string, Record<string, string[]>>> = {
  CBSE: {
    "Class 6": {
      Mathematics: ["Patterns in Mathematics", "Lines and Angles", "Number Play", "Data Handling and Presentation", "Prime Time", "Perimeter and Area", "Fractions", "Playing with Constructions", "Symmetry", "The Other Side of Zero"],
    },
    "Class 7": {
      Mathematics: ["Integers", "Fractions and Decimals", "Data Handling", "Simple Equations", "Lines and Angles", "The Triangle and its Properties", "Comparing Quantities", "Rational Numbers", "Perimeter and Area", "Algebraic Expressions", "Exponents and Powers", "Symmetry", "Visualising Solid Shapes"],
    },
    "Class 8": {
      Mathematics: ["Rational Numbers", "Linear Equations in One Variable", "Understanding Quadrilaterals", "Data Handling", "Squares and Square Roots", "Cubes and Cube Roots", "Comparing Quantities", "Algebraic Expressions and Identities", "Mensuration", "Exponents and Powers", "Direct and Inverse Proportions", "Factorisation", "Introduction to Graphs"],
    },
    "Class 9": {
      Mathematics: ["Number Systems", "Polynomials", "Coordinate Geometry", "Linear Equations in Two Variables", "Introduction to Euclid's Geometry", "Lines and Angles", "Triangles", "Quadrilaterals", "Circles", "Heron's Formula", "Surface Areas and Volumes", "Statistics"],
      Science: ["Matter in Our Surroundings", "Is Matter Around Us Pure", "Atoms and Molecules", "Structure of the Atom", "The Fundamental Unit of Life", "Tissues", "Motion", "Force and Laws of Motion", "Gravitation", "Work and Energy", "Sound", "Improvement in Food Resources"],
    },
    "Class 10": {
      Mathematics: ["Real Numbers", "Polynomials", "Pair of Linear Equations in Two Variables", "Quadratic Equations", "Arithmetic Progressions", "Triangles", "Coordinate Geometry", "Introduction to Trigonometry", "Some Applications of Trigonometry", "Circles", "Areas Related to Circles", "Surface Areas and Volumes", "Statistics", "Probability"],
      Science: ["Chemical Reactions and Equations", "Acids, Bases and Salts", "Metals and Non-metals", "Carbon and its Compounds", "Life Processes", "Control and Coordination", "How do Organisms Reproduce", "Heredity", "Light – Reflection and Refraction", "The Human Eye and the Colourful World", "Electricity", "Magnetic Effects of Electric Current", "Our Environment"],
    },
    "Class 11": {
      Mathematics: ["Sets", "Relations and Functions", "Trigonometric Functions", "Complex Numbers and Quadratic Equations", "Linear Inequalities", "Permutations and Combinations", "Binomial Theorem", "Sequences and Series", "Straight Lines", "Conic Sections", "Introduction to Three Dimensional Geometry", "Limits and Derivatives", "Statistics", "Probability"],
      "Applied Mathematics": ["Numbers, Quantification and Numerical Applications", "Sets", "Relations", "Sequences and Series", "Permutations and Combinations", "Mathematical Reasoning", "Calculus (Functions, Limits, Differentiation)", "Probability", "Descriptive Statistics", "Basics of Financial Mathematics", "Coordinate Geometry", "Mathematical Modelling"],
      Physics: ["Units and Measurements", "Motion in a Straight Line", "Motion in a Plane", "Laws of Motion", "Work, Energy and Power", "System of Particles and Rotational Motion", "Gravitation", "Mechanical Properties of Solids", "Mechanical Properties of Fluids", "Thermal Properties of Matter", "Thermodynamics", "Kinetic Theory", "Oscillations", "Waves"],
      Chemistry: ["Some Basic Concepts of Chemistry", "Structure of Atom", "Classification of Elements and Periodicity in Properties", "Chemical Bonding and Molecular Structure", "Thermodynamics", "Equilibrium", "Redox Reactions", "Organic Chemistry – Some Basic Principles and Techniques", "Hydrocarbons"],
      Biology: ["The Living World", "Biological Classification", "Plant Kingdom", "Animal Kingdom", "Morphology of Flowering Plants", "Anatomy of Flowering Plants", "Structural Organisation in Animals", "Cell: The Unit of Life", "Biomolecules", "Cell Cycle and Cell Division", "Photosynthesis in Higher Plants", "Respiration in Plants", "Plant Growth and Development", "Breathing and Exchange of Gases", "Body Fluids and Circulation", "Excretory Products and their Elimination", "Locomotion and Movement", "Neural Control and Coordination", "Chemical Coordination and Integration"],
    },
    "Class 12": {
      Mathematics: ["Relations and Functions", "Inverse Trigonometric Functions", "Matrices", "Determinants", "Continuity and Differentiability", "Application of Derivatives", "Integrals", "Application of Integrals", "Differential Equations", "Vector Algebra", "Three Dimensional Geometry", "Linear Programming", "Probability"],
      "Applied Mathematics": ["Numbers, Quantification and Numerical Applications", "Algebra (Matrices and Determinants)", "Calculus", "Probability Distributions", "Inferential Statistics", "Index Numbers and Time-based Data", "Financial Mathematics", "Linear Programming"],
      Physics: ["Electric Charges and Fields", "Electrostatic Potential and Capacitance", "Current Electricity", "Moving Charges and Magnetism", "Magnetism and Matter", "Electromagnetic Induction", "Alternating Current", "Electromagnetic Waves", "Ray Optics and Optical Instruments", "Wave Optics", "Dual Nature of Radiation and Matter", "Atoms", "Nuclei", "Semiconductor Electronics"],
      Chemistry: ["Solutions", "Electrochemistry", "Chemical Kinetics", "The d- and f-Block Elements", "Coordination Compounds", "Haloalkanes and Haloarenes", "Alcohols, Phenols and Ethers", "Aldehydes, Ketones and Carboxylic Acids", "Amines", "Biomolecules"],
      Biology: ["Sexual Reproduction in Flowering Plants", "Human Reproduction", "Reproductive Health", "Principles of Inheritance and Variation", "Molecular Basis of Inheritance", "Evolution", "Human Health and Disease", "Microbes in Human Welfare", "Biotechnology: Principles and Processes", "Biotechnology and its Applications", "Organisms and Populations", "Ecosystem", "Biodiversity and Conservation"],
    },
  },
  ICSE: {
    "Class 9": {
      Mathematics: ["Rational and Irrational Numbers", "Compound Interest", "Expansions", "Factorisation", "Simultaneous Linear Equations", "Indices", "Logarithms", "Triangles", "Mid-point Theorem", "Pythagoras Theorem", "Rectilinear Figures", "Statistics", "Mensuration", "Trigonometry", "Coordinate Geometry"],
    },
    "Class 10": {
      Mathematics: ["GST", "Banking", "Linear Inequations", "Quadratic Equations", "Ratio and Proportion", "Factorisation of Polynomials", "Matrices", "Arithmetic and Geometric Progression", "Coordinate Geometry", "Similarity", "Loci", "Circles", "Constructions", "Mensuration", "Trigonometry", "Statistics", "Probability"],
    },
  },
  ISC: {
    "Class 11": {
      Mathematics: ["Sets and Functions", "Trigonometry", "Complex Numbers", "Quadratic Equations", "Permutations and Combinations", "Mathematical Induction", "Binomial Theorem", "Sequence and Series", "Straight Lines", "Circles", "Conic Sections", "Limits and Derivatives", "Statistics", "Probability"],
    },
    "Class 12": {
      Mathematics: ["Relations and Functions", "Inverse Trigonometric Functions", "Matrices and Determinants", "Continuity, Differentiability and Differentiation", "Applications of Derivatives", "Indefinite Integrals", "Definite Integrals", "Differential Equations", "Probability", "Vectors", "Three Dimensional Geometry", "Application of Integrals", "Application of Calculus in Commerce and Economics", "Linear Regression", "Linear Programming"],
    },
  },
};

/** Boards that follow another board's syllabus by default. */
const ALIASES: Record<string, string> = { JEE: "CBSE", NEET: "CBSE", CUET: "CBSE", "State Board": "CBSE" };

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const BUILT_IN: Chapter[] = Object.entries(RAW).flatMap(([board, classes]) =>
  Object.entries(classes).flatMap(([classLevel, subjects]) =>
    Object.entries(subjects).flatMap(([subject, names]) =>
      names.map((name, i) => ({
        key: `${slug(board)}-${slug(classLevel)}-${slug(subject)}-${i + 1}`,
        board,
        classLevel,
        subject,
        session: SESSION,
        number: i + 1,
        name,
        topics: [],
      })),
    ),
  ),
);

// ---------- custom chapters (admin configured) ----------
const CUSTOM_KEY = "examforge.chapters.v1";
let custom: Chapter[] = [];
let customSchool: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function loadLocal() {
  try {
    custom = JSON.parse(window.localStorage.getItem(CUSTOM_KEY) ?? "[]") as Chapter[];
  } catch {
    custom = [];
  }
}

export async function setChapterSchool(schoolId: string | null) {
  if (typeof window === "undefined") return;
  customSchool = schoolId;
  loaded = true;
  if (!schoolId) {
    loadLocal();
    emit();
    return;
  }
  const { data } = await supabase.from("syllabus_chapters").select("*").eq("school_id", schoolId);
  custom = (data ?? []).map((r) => ({
    key: `custom-${r.id}`,
    board: r.board,
    classLevel: r.class_level,
    subject: r.subject,
    session: r.session,
    number: r.number,
    name: r.name,
    topics: r.topics,
    custom: true,
  }));
  emit();
}

export async function addCustomChapters(items: Omit<Chapter, "key" | "custom">[]) {
  if (customSchool) {
    const { error } = await supabase.from("syllabus_chapters").insert(
      items.map((c) => ({
        school_id: customSchool!,
        board: c.board,
        class_level: c.classLevel,
        subject: c.subject,
        session: c.session,
        number: c.number,
        name: c.name,
        topics: c.topics,
      })),
    );
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
    return;
  }
  custom = [...custom, ...items.map((c) => ({ ...c, key: `custom-${crypto.randomUUID()}`, custom: true }))];
  window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  emit();
}

export async function removeCustomChapter(key: string) {
  if (customSchool) {
    await supabase.from("syllabus_chapters").delete().eq("id", key.replace("custom-", ""));
    await setChapterSchool(customSchool);
    return;
  }
  custom = custom.filter((c) => c.key !== key);
  window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    queueMicrotask(() => {
      loadLocal();
      emit();
    });
  }
  return () => listeners.delete(l);
}
const EMPTY: Chapter[] = [];
export function useCustomChapters() {
  return useSyncExternalStore(subscribe, () => custom, () => EMPTY);
}

/** Chapters for a board/class/subject. Custom chapters override the built-in list when present. */
export function chaptersFor(
  board: string,
  classLevel: string,
  subject: string,
  customList: Chapter[] = custom,
): Chapter[] {
  const match = (c: Chapter, b: string) =>
    (b === "All" || c.board === b) && c.classLevel === classLevel && c.subject === subject;
  const own = customList.filter((c) => match(c, board));
  if (own.length) return [...own].sort((a, b) => a.number - b.number);
  const b = board === "All" ? "CBSE" : (ALIASES[board] ?? board);
  const found = BUILT_IN.filter((c) => match(c, b));
  // Dedupe by name when "All" boards are combined.
  const seen = new Set<string>();
  return found.filter((c) => (seen.has(c.name) ? false : (seen.add(c.name), true)));
}

export function hasSyllabus(board: string, classLevel: string, subject: string) {
  return chaptersFor(board, classLevel, subject).length > 0;
}

export function normaliseChapterName(s: string) {
  return s
    .toLowerCase()
    .replace(/^(chapter|ch\.?|unit)\s*\d+\s*[:.\-–]?\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Finds the syllabus chapter matching a name or number. Returns null when ambiguous/unknown. */
export function matchChapter(
  name: string,
  number: number | null,
  list: Chapter[],
): Chapter | null {
  const n = normaliseChapterName(name);
  if (n) {
    const exact = list.find((c) => normaliseChapterName(c.name) === n);
    if (exact) return exact;
    const partial = list.filter(
      (c) => normaliseChapterName(c.name).includes(n) || n.includes(normaliseChapterName(c.name)),
    );
    if (partial.length === 1) return partial[0]!;
  }
  if (number && !n) return list.find((c) => c.number === number) ?? null;
  return null;
}

/** Converts "12", "XII", "class 12", "Grade 12" into "Class 12". */
export function normaliseClass(value: string): string {
  const v = value.trim();
  if (!v) return v;
  const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
  const m = v.match(/(\d{1,2}|xii|xi|ix|x|viii|vii|vi|iv|v|iii|ii|i)\s*$/i);
  if (!m) return v;
  const num = /\d/.test(m[1]!) ? Number(m[1]) : roman[m[1]!.toLowerCase()];
  return num && num >= 1 && num <= 12 ? `Class ${num}` : v;
}
