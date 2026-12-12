import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { boardList, formatTopicList, subjectList, topicList } from "./types";

export const NO_CLASS = "No Class";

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

type ChapterSpec = string | { name: string; topics?: string[] };

/** Built-in syllabus, keyed by board → class → subject. Boards sharing a syllabus are aliased below. */
const RAW: Record<string, Record<string, Record<string, ChapterSpec[]>>> = {
  CBSE: {
    "Class 6": {
      Mathematics: [
        "Patterns in Mathematics",
        "Lines and Angles",
        "Number Play",
        "Data Handling and Presentation",
        "Prime Time",
        "Perimeter and Area",
        "Fractions",
        "Playing with Constructions",
        "Symmetry",
        "The Other Side of Zero",
      ],
    },
    "Class 7": {
      Mathematics: [
        "Integers",
        "Fractions and Decimals",
        "Data Handling",
        "Simple Equations",
        "Lines and Angles",
        "The Triangle and its Properties",
        "Comparing Quantities",
        "Rational Numbers",
        "Perimeter and Area",
        "Algebraic Expressions",
        "Exponents and Powers",
        "Symmetry",
        "Visualising Solid Shapes",
      ],
    },
    "Class 8": {
      Mathematics: [
        "Rational Numbers",
        "Linear Equations in One Variable",
        "Understanding Quadrilaterals",
        "Data Handling",
        "Squares and Square Roots",
        "Cubes and Cube Roots",
        "Comparing Quantities",
        "Algebraic Expressions and Identities",
        "Mensuration",
        "Exponents and Powers",
        "Direct and Inverse Proportions",
        "Factorisation",
        "Introduction to Graphs",
      ],
    },
    "Class 9": {
      Mathematics: [
        { name: "Number Systems", topics: ["Irrational Numbers", "Real Numbers & Decimals", "Laws of Exponents & Rationalisation"] },
        { name: "Polynomials", topics: ["Zeroes & Remainder Theorem", "Factorisation of Polynomials", "Algebraic Identities"] },
        { name: "Coordinate Geometry", topics: ["Cartesian Plane & Quadrants", "Plotting Points"] },
        { name: "Linear Equations in Two Variables", topics: ["Standard Form & Solutions", "Graph & Line Equations"] },
        { name: "Introduction to Euclid's Geometry", topics: ["Euclid's Definitions & Axioms", "Euclid's Postulates"] },
        { name: "Lines and Angles", topics: ["Pairs of Angles", "Parallel Lines & Transversal"] },
        { name: "Triangles", topics: ["Congruence Criteria (SAS, ASA, SSS, RHS)", "Properties of Isosceles Triangles"] },
        { name: "Quadrilaterals", topics: ["Properties of Parallelograms", "Mid-Point Theorem"] },
        { name: "Circles", topics: ["Chords & Perpendicular from Centre", "Angles Subtended & Cyclic Quadrilaterals"] },
        { name: "Heron's Formula", topics: ["Area of Triangle by Heron's Formula"] },
        { name: "Surface Areas and Volumes", topics: ["Right Circular Cone", "Sphere & Hemisphere"] },
        { name: "Statistics", topics: ["Bar Graphs", "Histograms & Frequency Polygons"] },
      ],
      Science: [
        "Matter in Our Surroundings",
        "Is Matter Around Us Pure",
        "Atoms and Molecules",
        "Structure of the Atom",
        "The Fundamental Unit of Life",
        "Tissues",
        "Motion",
        "Force and Laws of Motion",
        "Gravitation",
        "Work and Energy",
        "Sound",
        "Improvement in Food Resources",
      ],
    },
    "Class 10": {
      Mathematics: [
        { name: "Real Numbers", topics: ["Fundamental Theorem of Arithmetic", "HCF & LCM", "Irrationality Proofs"] },
        { name: "Polynomials", topics: ["Geometrical Meaning of Zeroes", "Zeroes & Coefficients Relationship"] },
        { name: "Pair of Linear Equations in Two Variables", topics: ["Graphical Method & Consistency", "Substitution & Elimination Methods"] },
        { name: "Quadratic Equations", topics: ["Factorisation & Quadratic Formula", "Nature of Roots (Discriminant)"] },
        { name: "Arithmetic Progressions", topics: ["nth Term of an AP", "Sum of First n Terms"] },
        { name: "Triangles", topics: ["Basic Proportionality Theorem (Thales)", "Similarity Criteria (AA, SAS, SSS)"] },
        { name: "Coordinate Geometry", topics: ["Distance Formula", "Section & Mid-Point Formula"] },
        { name: "Introduction to Trigonometry", topics: ["Trigonometric Ratios & Standard Angles", "Trigonometric Identities"] },
        { name: "Some Applications of Trigonometry", topics: ["Heights & Distances (Elevation & Depression)"] },
        { name: "Circles", topics: ["Tangent to a Circle", "Tangents from an External Point"] },
        { name: "Areas Related to Circles", topics: ["Area of Sector", "Area of Segment & Arc Length"] },
        { name: "Surface Areas and Volumes", topics: ["Surface Area of Combined Solids", "Volume of Combined Solids"] },
        { name: "Statistics", topics: ["Mean of Grouped Data", "Median & Mode of Grouped Data"] },
        { name: "Probability", topics: ["Classical Probability", "Complementary & Compound Events"] },
      ],
      Science: [
        "Chemical Reactions and Equations",
        "Acids, Bases and Salts",
        "Metals and Non-metals",
        "Carbon and its Compounds",
        "Life Processes",
        "Control and Coordination",
        "How do Organisms Reproduce",
        "Heredity",
        "Light – Reflection and Refraction",
        "The Human Eye and the Colourful World",
        "Electricity",
        "Magnetic Effects of Electric Current",
        "Our Environment",
      ],
    },
    "Class 11": {
      Mathematics: [
        { name: "Sets", topics: ["Types & Subsets", "Venn Diagrams & Set Operations", "Complement of a Set"] },
        { name: "Relations and Functions", topics: ["Cartesian Product & Relations", "Domain, Range & Standard Functions"] },
        { name: "Trigonometric Functions", topics: ["Degree & Radian Measure", "Trig Ratios & Allied Angles", "Sum, Difference & Multiple-Angle Identities"] },
        { name: "Complex Numbers and Quadratic Equations", topics: ["Algebra of Complex Numbers", "Modulus, Conjugate & Argand Plane"] },
        { name: "Linear Inequalities", topics: ["Algebraic Solutions in One Variable", "Number Line Representation"] },
        { name: "Permutations and Combinations", topics: ["Fundamental Principle & Permutations", "Combinations & Applications"] },
        { name: "Binomial Theorem", topics: ["Binomial Expansion for Positive Indices"] },
        { name: "Sequences and Series", topics: ["Geometric Progression (GP)", "AM-GM Relationship"] },
        { name: "Straight Lines", topics: ["Slope & Forms of Line Equation", "Angle & Distance from a Point to a Line"] },
        { name: "Conic Sections", topics: ["Circle", "Parabola", "Ellipse & Hyperbola"] },
        { name: "Introduction to Three Dimensional Geometry", topics: ["3D Coordinate Axes & Octants", "Distance Formula in 3D"] },
        { name: "Limits and Derivatives", topics: ["Algebraic & Trigonometric Limits", "First Principle & Differentiation Rules"] },
        { name: "Statistics", topics: ["Mean Deviation", "Variance & Standard Deviation"] },
        { name: "Probability", topics: ["Sample Space & Events", "Axiomatic Probability & Addition Rule"] },
      ],
      "Applied Mathematics": [
        { name: "Numbers, Quantification and Numerical Applications", topics: ["Binary Numbers", "Indices & Logarithms", "Calendar, Clock, Time & Work"] },
        { name: "Sets", topics: ["Types & Subsets", "Set Operations & Venn Diagrams"] },
        { name: "Relations", topics: ["Cartesian Product & Relations", "Types of Relations"] },
        { name: "Sequences and Series", topics: ["AP & GP", "Special Series & Applications"] },
        { name: "Permutations and Combinations", topics: ["Counting Principle & Permutations", "Combinations"] },
        { name: "Mathematical Reasoning", topics: ["Logical & Coding-Decoding Reasoning", "Blood Relations & Syllogisms"] },
        { name: "Calculus (Functions, Limits, Differentiation)", topics: ["Functions & Graphs", "Limits & Continuity", "Differentiation Rules"] },
        { name: "Probability", topics: ["Events & Classical Probability", "Conditional Probability & Bayes' Theorem"] },
        { name: "Descriptive Statistics", topics: ["Central Tendency & Dispersion", "Skewness & Correlation"] },
        { name: "Basics of Financial Mathematics", topics: ["Simple & Compound Interest", "Annuities, Taxes & Utility Bills"] },
        { name: "Coordinate Geometry", topics: ["Straight Lines", "Circles & Parabola"] },
        { name: "Mathematical Modelling", topics: ["Linear & Quadratic Models"] },
      ],
      Physics: [
        "Units and Measurements",
        "Motion in a Straight Line",
        "Motion in a Plane",
        "Laws of Motion",
        "Work, Energy and Power",
        "System of Particles and Rotational Motion",
        "Gravitation",
        "Mechanical Properties of Solids",
        "Mechanical Properties of Fluids",
        "Thermal Properties of Matter",
        "Thermodynamics",
        "Kinetic Theory",
        "Oscillations",
        "Waves",
      ],
      Chemistry: [
        "Some Basic Concepts of Chemistry",
        "Structure of Atom",
        "Classification of Elements and Periodicity in Properties",
        "Chemical Bonding and Molecular Structure",
        "Thermodynamics",
        "Equilibrium",
        "Redox Reactions",
        "Organic Chemistry – Some Basic Principles and Techniques",
        "Hydrocarbons",
      ],
      Biology: [
        "The Living World",
        "Biological Classification",
        "Plant Kingdom",
        "Animal Kingdom",
        "Morphology of Flowering Plants",
        "Anatomy of Flowering Plants",
        "Structural Organisation in Animals",
        "Cell: The Unit of Life",
        "Biomolecules",
        "Cell Cycle and Cell Division",
        "Photosynthesis in Higher Plants",
        "Respiration in Plants",
        "Plant Growth and Development",
        "Breathing and Exchange of Gases",
        "Body Fluids and Circulation",
        "Excretory Products and their Elimination",
        "Locomotion and Movement",
        "Neural Control and Coordination",
        "Chemical Coordination and Integration",
      ],
    },
    "Class 12": {
      Mathematics: [
        { name: "Relations and Functions", topics: ["Types of Relations", "One-One & Onto Functions"] },
        { name: "Inverse Trigonometric Functions", topics: ["Domain, Range & Principal Value", "Graphs of Inverse Trig Functions"] },
        { name: "Matrices", topics: ["Types & Order of Matrices", "Matrix Operations & Multiplication", "Transpose, Symmetric & Skew-Symmetric", "Invertible Matrices"] },
        { name: "Determinants", topics: ["Determinant & Area of Triangle", "Minors & Cofactors", "Adjoint & Inverse of Matrix", "Linear Equations (Matrix Method)"] },
        { name: "Continuity and Differentiability", topics: ["Continuity & Differentiability", "Chain Rule & Inverse Trig Derivatives", "Implicit, Log & Parametric Differentiation", "Second-Order Derivatives"] },
        { name: "Application of Derivatives", topics: ["Rate of Change", "Increasing & Decreasing Functions", "Maxima & Minima"] },
        { name: "Integrals", topics: ["Substitution & Trig Integrals", "Partial Fractions", "Integration by Parts", "Definite Integrals & Properties"] },
        { name: "Application of Integrals", topics: ["Area Under Simple Curves"] },
        { name: "Differential Equations", topics: ["Order, Degree & Solutions", "Variable Separable Method", "Homogeneous Differential Equations", "Linear Differential Equations"] },
        { name: "Vector Algebra", topics: ["Magnitude, Direction Cosines & Types", "Vector Addition & Section Formula", "Dot Product & Projection", "Cross Product"] },
        { name: "Three Dimensional Geometry", topics: ["Direction Cosines & Ratios", "Equation of a Line in Space", "Angle & Shortest Distance Between Lines"] },
        { name: "Linear Programming", topics: ["Formulation & Constraints", "Graphical Method & Optimal Solution"] },
        { name: "Probability", topics: ["Conditional Probability & Multiplication Rule", "Independent Events", "Total Probability & Bayes' Theorem"] },
      ],
      "Applied Mathematics": [
        { name: "Numbers, Quantification and Numerical Applications", topics: ["Modulo Arithmetic", "Alligation & Mixture", "Boats, Pipes & Races", "Numerical Inequalities"] },
        { name: "Algebra (Matrices and Determinants)", topics: ["Matrices & Transpose", "Determinants & Inverse", "Simultaneous Linear Equations"] },
        { name: "Calculus", topics: ["Higher-Order Derivatives & Marginals", "Increasing/Decreasing & Maxima/Minima", "Integrals & Consumer/Producer Surplus", "Differential Equations"] },
        { name: "Probability Distributions", topics: ["Random Variables, Expectation & Variance", "Binomial & Poisson Distributions", "Normal Distribution (Z-Score)"] },
        { name: "Inferential Statistics", topics: ["Population, Sample & Parameters", "Central Limit Theorem", "Hypothesis Testing & One-Sample t-Test"] },
        { name: "Index Numbers and Time-based Data", topics: ["Time Series Components", "Secular Trend (Moving Average & Least Squares)"] },
        { name: "Financial Mathematics", topics: ["Perpetuity & Sinking Funds", "Bond Valuation & EMI", "CAGR & Linear Depreciation"] },
        { name: "Linear Programming", topics: ["Formulation & Corner Point Method", "Feasible Region & Optimal Solution"] },
      ],
      Physics: [
        "Electric Charges and Fields",
        "Electrostatic Potential and Capacitance",
        "Current Electricity",
        "Moving Charges and Magnetism",
        "Magnetism and Matter",
        "Electromagnetic Induction",
        "Alternating Current",
        "Electromagnetic Waves",
        "Ray Optics and Optical Instruments",
        "Wave Optics",
        "Dual Nature of Radiation and Matter",
        "Atoms",
        "Nuclei",
        "Semiconductor Electronics",
      ],
      Chemistry: [
        "Solutions",
        "Electrochemistry",
        "Chemical Kinetics",
        "The d- and f-Block Elements",
        "Coordination Compounds",
        "Haloalkanes and Haloarenes",
        "Alcohols, Phenols and Ethers",
        "Aldehydes, Ketones and Carboxylic Acids",
        "Amines",
        "Biomolecules",
      ],
      Biology: [
        "Sexual Reproduction in Flowering Plants",
        "Human Reproduction",
        "Reproductive Health",
        "Principles of Inheritance and Variation",
        "Molecular Basis of Inheritance",
        "Evolution",
        "Human Health and Disease",
        "Microbes in Human Welfare",
        "Biotechnology: Principles and Processes",
        "Biotechnology and its Applications",
        "Organisms and Populations",
        "Ecosystem",
        "Biodiversity and Conservation",
      ],
    },
  },
  ICSE: {
    "Class 9": {
      Mathematics: [
        "Rational and Irrational Numbers",
        "Compound Interest",
        "Expansions",
        "Factorisation",
        "Simultaneous Linear Equations",
        "Indices",
        "Logarithms",
        "Triangles",
        "Mid-point Theorem",
        "Pythagoras Theorem",
        "Rectilinear Figures",
        "Statistics",
        "Mensuration",
        "Trigonometry",
        "Coordinate Geometry",
      ],
    },
    "Class 10": {
      Mathematics: [
        "GST",
        "Banking",
        "Linear Inequations",
        "Quadratic Equations",
        "Ratio and Proportion",
        "Factorisation of Polynomials",
        "Matrices",
        "Arithmetic and Geometric Progression",
        "Coordinate Geometry",
        "Similarity",
        "Loci",
        "Circles",
        "Constructions",
        "Mensuration",
        "Trigonometry",
        "Statistics",
        "Probability",
      ],
    },
  },
  ISC: {
    "Class 11": {
      Mathematics: [
        "Sets and Functions",
        "Trigonometry",
        "Complex Numbers",
        "Quadratic Equations",
        "Permutations and Combinations",
        "Mathematical Induction",
        "Binomial Theorem",
        "Sequence and Series",
        "Straight Lines",
        "Circles",
        "Conic Sections",
        "Limits and Derivatives",
        "Statistics",
        "Probability",
      ],
    },
    "Class 12": {
      Mathematics: [
        "Relations and Functions",
        "Inverse Trigonometric Functions",
        "Matrices and Determinants",
        "Continuity, Differentiability and Differentiation",
        "Applications of Derivatives",
        "Indefinite Integrals",
        "Definite Integrals",
        "Differential Equations",
        "Probability",
        "Vectors",
        "Three Dimensional Geometry",
        "Application of Integrals",
        "Application of Calculus in Commerce and Economics",
        "Linear Regression",
        "Linear Programming",
      ],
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
    Object.entries(subjects).flatMap(([subject, specs]) =>
      specs.map((spec, i) => {
        const name = typeof spec === "string" ? spec : spec.name;
        const topics = typeof spec === "string" ? [] : [...(spec.topics ?? [])];
        return {
          key: `${slug(board)}-${slug(classLevel)}-${slug(subject)}-${i + 1}`,
          board,
          classLevel,
          subject,
          session: SESSION,
          number: i + 1,
          name,
          topics,
        };
      }),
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

function saveLocal() {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  }
  emit();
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
    topics: Array.isArray(r.topics) ? r.topics : [],
    custom: true,
  }));
  emit();
}

function builtInForScope(board: string, classLevel: string, subject: string): Chapter[] {
  const b = board === "All" ? "CBSE" : (ALIASES[board] ?? board);
  return BUILT_IN.filter((c) => c.board === b && c.classLevel === classLevel && c.subject === subject);
}

/** Ensures a board/class/subject scope has editable custom rows, materializing built-in chapters if needed. */
async function ensureCustomScope(board: string, classLevel: string, subject: string): Promise<Chapter[]> {
  const existing = custom.filter(
    (c) => c.board === board && c.classLevel === classLevel && c.subject === subject,
  );
  if (existing.length > 0) return existing;

  const seed = builtInForScope(board, classLevel, subject);
  if (!seed.length) return [];

  if (customSchool) {
    const { error } = await supabase.from("syllabus_chapters").insert(
      seed.map((c) => ({
        school_id: customSchool!,
        board,
        class_level: classLevel,
        subject,
        session: c.session,
        number: c.number,
        name: c.name,
        topics: c.topics,
      })),
    );
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
  } else {
    const created: Chapter[] = seed.map((c) => ({
      ...c,
      board,
      classLevel,
      subject,
      key: `custom-${crypto.randomUUID()}`,
      custom: true,
    }));
    custom = [...custom, ...created];
    saveLocal();
  }
  return custom.filter((c) => c.board === board && c.classLevel === classLevel && c.subject === subject);
}

export async function addCustomChapters(items: Omit<Chapter, "key" | "custom">[]) {
  if (!items.length) return;
  const first = items[0]!;
  // Materialize built-in chapters first if the scope isn't custom yet so adding chapters never wipes existing ones.
  const scopeRows = await ensureCustomScope(first.board, first.classLevel, first.subject);
  const existingNorms = new Set(scopeRows.map((c) => normaliseChapterName(c.name)));
  const fresh = items.filter((c) => !existingNorms.has(normaliseChapterName(c.name)));
  if (!fresh.length) return;

  const startNum = scopeRows.reduce((m, c) => Math.max(m, c.number), 0);
  if (customSchool) {
    const { error } = await supabase.from("syllabus_chapters").insert(
      fresh.map((c, idx) => ({
        school_id: customSchool!,
        board: c.board,
        class_level: c.classLevel,
        subject: c.subject,
        session: c.session,
        number: startNum + idx + 1,
        name: c.name,
        topics: c.topics,
      })),
    );
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
    return;
  }
  custom = [
    ...custom,
    ...fresh.map((c, idx) => ({
      ...c,
      number: startNum + idx + 1,
      key: `custom-${crypto.randomUUID()}`,
      custom: true,
    })),
  ];
  saveLocal();
}

export async function removeCustomChapter(key: string) {
  if (customSchool) {
    await supabase.from("syllabus_chapters").delete().eq("id", key.replace("custom-", ""));
    await setChapterSchool(customSchool);
    return;
  }
  custom = custom.filter((c) => c.key !== key);
  saveLocal();
}

/** Renames a chapter in the syllabus (materializing built-in chapters first if needed). */
export async function renameSyllabusChapter(
  ctx: { board: string; classLevel: string; subject: string },
  oldName: string,
  nextName: string,
): Promise<{ chapter: Chapter; previousName: string }> {
  const clean = nextName.trim();
  if (!clean) throw new Error("Chapter name cannot be empty.");
  const scopeRows = await ensureCustomScope(ctx.board, ctx.classLevel, ctx.subject);
  const target = scopeRows.find((c) => c.name === oldName)
    ?? scopeRows.find((c) => normaliseChapterName(c.name) === normaliseChapterName(oldName));
  if (!target) throw new Error(`Chapter “${oldName}” not found in this syllabus.`);

  const duplicate = scopeRows.find(
    (c) => c.key !== target.key && normaliseChapterName(c.name) === normaliseChapterName(clean),
  );
  if (duplicate) throw new Error(`A chapter named “${duplicate.name}” already exists.`);

  if (customSchool) {
    const { error } = await supabase
      .from("syllabus_chapters")
      .update({ name: clean })
      .eq("id", target.key.replace("custom-", ""));
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
  } else {
    custom = custom.map((c) => (c.key === target.key ? { ...c, name: clean } : c));
    saveLocal();
  }
  const updated = custom.find((c) => c.key === target.key) ?? { ...target, name: clean };
  return { chapter: updated, previousName: target.name };
}

/** Updates the topics list for a chapter in the syllabus (materializing built-in chapters first if needed). */
export async function updateChapterTopics(
  ctx: { board: string; classLevel: string; subject: string },
  chapterName: string,
  topics: string[],
): Promise<Chapter> {
  const cleaned = Array.from(
    new Map(
      topics
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => [t.toLowerCase(), t]),
    ).values(),
  );
  const scopeRows = await ensureCustomScope(ctx.board, ctx.classLevel, ctx.subject);
  const target = scopeRows.find((c) => c.name === chapterName)
    ?? scopeRows.find((c) => normaliseChapterName(c.name) === normaliseChapterName(chapterName));
  if (!target) throw new Error(`Chapter “${chapterName}” not found in this syllabus.`);

  if (customSchool) {
    const { error } = await supabase
      .from("syllabus_chapters")
      .update({ topics: cleaned })
      .eq("id", target.key.replace("custom-", ""));
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
  } else {
    custom = custom.map((c) => (c.key === target.key ? { ...c, topics: cleaned } : c));
    saveLocal();
  }
  return custom.find((c) => c.key === target.key) ?? { ...target, topics: cleaned };
}

/** Removes custom overrides for a board/class/subject so the built-in syllabus takes over again. */
export async function resetCustomChapters(ctx: { board: string; classLevel: string; subject: string }) {
  if (customSchool) {
    const { error } = await supabase
      .from("syllabus_chapters")
      .delete()
      .eq("school_id", customSchool)
      .eq("board", ctx.board)
      .eq("class_level", ctx.classLevel)
      .eq("subject", ctx.subject);
    if (error) throw new Error(error.message);
    await setChapterSchool(customSchool);
    return;
  }
  custom = custom.filter(
    (c) => !(c.board === ctx.board && c.classLevel === ctx.classLevel && c.subject === ctx.subject),
  );
  saveLocal();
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

/** Chapters for one or more comma-separated boards/classes/subjects. Custom chapters override built-in per scope. */
export function chaptersFor(
  board: string,
  classLevel: string,
  subject: string,
  customList: Chapter[] = custom,
): Chapter[] {
  const boards = board === "All" || !board.trim() ? ["All"] : boardList(board);
  const classes = classList(classLevel);
  const subjects = subjectList(subject);
  if (!classes.length || !subjects.length) return [];

  const collected: Chapter[] = [];
  for (const cls of classes) {
    for (const sub of subjects) {
      const subLower = sub.toLowerCase();
      for (const b of boards) {
        const own = customList.filter(
          (c) => (b === "All" || c.board === b) && c.classLevel === cls && c.subject.toLowerCase() === subLower,
        );
        if (own.length) {
          collected.push(...[...own].sort((a, bRow) => a.number - bRow.number));
          continue;
        }
        const eff = b === "All" ? "CBSE" : (ALIASES[b] ?? b);
        collected.push(
          ...BUILT_IN.filter(
            (c) => c.board === eff && c.classLevel === cls && c.subject.toLowerCase() === subLower,
          ),
        );
      }
    }
  }

  // Dedupe by chapter name while preserving order and merging topics across combined scopes.
  const byName = new Map<string, Chapter>();
  for (const ch of collected) {
    const existing = byName.get(ch.name);
    if (!existing) {
      byName.set(ch.name, { ...ch, topics: [...ch.topics] });
    } else if (ch.topics.length) {
      const seenTopic = new Set(existing.topics.map((t) => t.toLowerCase()));
      for (const t of ch.topics) {
        if (!seenTopic.has(t.toLowerCase())) {
          seenTopic.add(t.toLowerCase());
          existing.topics.push(t);
        }
      }
    }
  }
  return Array.from(byName.values());
}

export function hasBuiltInSyllabus(board: string, classLevel: string, subject: string): boolean {
  return builtInForScope(board, classLevel, subject).length > 0;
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

/** Splits a single or comma-separated class field into normalised unique class labels. */
export function classList(value: string | undefined | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[,;/|]+/)) {
    const norm = normaliseClass(part);
    if (!norm || norm.toLowerCase() === "all") continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function formatClassList(classes: readonly string[]): string {
  return classList(classes.join(", ")).join(", ");
}

/** Matches single or multi-class question values against a filter ("All", "No Class", "Class 12", or an array). */
export function matchesClassFilter(
  questionClass: string | undefined | null,
  filter: string | readonly string[],
): boolean {
  const rawTokens =
    typeof filter === "string"
      ? filter.trim().toLowerCase() === NO_CLASS.toLowerCase()
        ? [NO_CLASS]
        : classList(filter)
      : filter.flatMap((part) => (part.trim().toLowerCase() === NO_CLASS.toLowerCase() ? [NO_CLASS] : classList(part)));
  const wanted = rawTokens.map((c) => c.trim().toLowerCase()).filter((c) => c && c !== "all");
  if (!wanted.length) return true;
  const target = classList(questionClass).map((c) => c.toLowerCase());
  if (wanted.includes(NO_CLASS.toLowerCase()) && target.length === 0) return true;
  return wanted.some((w) => w !== NO_CLASS.toLowerCase() && target.includes(w));
}

/** Formats canonical chapters and topics for extraction prompts. */
export function syllabusPromptBlock(
  board: string,
  classLevel: string,
  subject: string,
  customList: Chapter[] = custom,
): string {
  const list = chaptersFor(board, classLevel, subject, customList);
  if (!list.length) return "";
  const lines = list.map((c) =>
    c.topics.length ? `- ${c.name} (topics: ${c.topics.join("; ")})` : `- ${c.name}`,
  );
  return `Official syllabus chapters & topics for ${board} ${classLevel} ${subject} (prefer these exact names):\n${lines.join("\n")}`;
}

/** Resolves an extracted chapter & topic(s) against the configured syllabus without inventing off-syllabus names. */
export function resolveExtractedChapterTopic(
  item: { board: string; classLevel: string; subject: string; chapter: string; topic?: string | undefined },
  customList: Chapter[] = custom,
): { chapter: string; chapterKey?: string | undefined; topic?: string | undefined } {
  const list = chaptersFor(item.board || "CBSE", item.classLevel, item.subject, customList);
  const matched = matchChapter(item.chapter, null, list);
  const topics = topicList(item.topic);
  if (!matched) {
    return { chapter: item.chapter, topic: formatTopicList(topics) || undefined };
  }
  const resolvedTopics = topics.map((rawTopic) =>
    matched.topics.length
      ? matched.topics.find((t) => normaliseChapterName(t) === normaliseChapterName(rawTopic)) ?? rawTopic
      : rawTopic,
  );
  return {
    chapter: matched.name,
    chapterKey: matched.key,
    topic: formatTopicList(resolvedTopics) || undefined,
  };
}

