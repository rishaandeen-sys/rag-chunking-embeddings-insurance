/*
 * build_full_report.js - the full mini-project report (single column), following
 * the structure of the course's reference report: cover with team table, abstract,
 * contents, eleven numbered sections, team contributions, references, appendices.
 *
 *   node report/build_full_report.js
 *
 * Page numbers in the contents are filled from report/_full_toc_pages.json, which is
 * produced by measuring a first render (see tools/full_report_toc.py).
 * Every quantitative claim is read from results/*.json|csv.
 */
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType, Table, TableRow,
  TableCell, WidthType, BorderStyle, ShadingType, Footer, PageNumber, ExternalHyperlink,
  TabStopType, LevelFormat, VerticalAlign, PageBreak, LeaderType,
} = require("docx");

const ROOT = path.resolve(__dirname, "..");
const S = JSON.parse(fs.readFileSync(path.join(ROOT, "results", "summary.json"), "utf8"));
const ST = JSON.parse(fs.readFileSync(path.join(ROOT, "results", "stats.json"), "utf8"));
const GOLD = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "goldset.json"), "utf8"));
const DEMO = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "demo_questions.json"), "utf8"));
const TOC_FILE = path.join(ROOT, "report", "_full_toc_pages.json");
const TOC = fs.existsSync(TOC_FILE) ? JSON.parse(fs.readFileSync(TOC_FILE, "utf8")) : {};
const FIG = path.join(ROOT, "figures");
const REPO = "https://github.com/rishaandeen-sys/rag-chunking-embeddings-insurance";

// ------------------------------------------------------------------ formatting helpers
const SERIF = "Times New Roman";
const MONO = "Courier New";
const BODY = 22;          // 11 pt
const SMALL = 19;         // 9.5 pt
const TINY = 17;          // 8.5 pt
const TEXT_W = 9026;      // A4 width minus two 1-inch margins, in DXA
const n = (v, d = 3) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "n/a" : Number(v).toFixed(d));
const pct = (v, d = 1) => (100 * Number(v)).toFixed(d);
const int = (v) => Number(v).toLocaleString("en-US");
const NICE = {
  fixed: "Fixed-size", recursive: "Recursive", semantic: "Semantic", parent_child: "Parent–child",
  minilm: "MiniLM-L6", bge_small: "bge-small", bge_base: "bge-base",
  bge_base_256: "bge-base → 256d", arctic_mrl_256: "arctic → 256d (MRL)",
  dense: "Dense", sparse: "BM25", hybrid_rrf: "Hybrid RRF", hybrid_rerank: "Hybrid + re-rank",
};
const nice = (k) => NICE[k] || k;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"];

let tableNo = 0, figNo = 0, eqNo = 0, listInstance = 0;

// paragraphs ----------------------------------------------------------------------------
function runs(text, base = {}) {
  // **bold** and _italic_ inline markup
  const out = [];
  const re = /(\*\*[^*]+\*\*|_[^_]+_)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: SERIF, size: BODY, ...base }));
    const t = m[0];
    if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), font: SERIF, size: BODY, bold: true, ...base }));
    else out.push(new TextRun({ text: t.slice(1, -1), font: SERIF, size: BODY, italics: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: SERIF, size: BODY, ...base }));
  return out;
}
const P = (text, o = {}) => new Paragraph({
  alignment: o.align || AlignmentType.JUSTIFIED,
  spacing: { before: o.before ?? 0, after: o.after ?? 120, line: 276 },
  indent: o.noIndent ? undefined : { firstLine: 360 },
  keepNext: o.keepNext,
  children: runs(text, o.run || {}),
});
const Pplain = (text, o = {}) => P(text, { noIndent: true, ...o });

function bullets(items) {
  return items.map((t) => new Paragraph({
    numbering: { reference: "bullets", level: 0 },
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 70, line: 264 },
    children: runs(t),
  }));
}
function numbered(items) {
  const inst = ++listInstance;
  return items.map((t) => new Paragraph({
    numbering: { reference: "numbers", level: 0, instance: inst },
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 70, line: 264 },
    children: runs(t),
  }));
}

// headings and contents entries ------------------------------------------------------------
const TOC_ENTRIES = [];
let secIdx = -1, subIdx = 0;
function section(title) {
  secIdx += 1; subIdx = 0;
  const num = ROMAN[secIdx];
  TOC_ENTRIES.push({ key: num, label: num, title, level: 0, find: `${num}. ${title.toUpperCase()}` });
  return new Paragraph({
    alignment: AlignmentType.CENTER, keepNext: true, keepLines: true,
    spacing: { before: 300, after: 160 },
    children: [new TextRun({ text: `${num}. ${title.toUpperCase()}`, font: SERIF, size: 24 })],
  });
}
function sub(title) {
  const letter = String.fromCharCode(65 + subIdx); subIdx += 1;
  const num = ROMAN[secIdx];
  TOC_ENTRIES.push({ key: `${num}-${letter}`, label: `${num}-${letter}`, title, level: 1, find: `${letter}. ${title}` });
  return new Paragraph({
    keepNext: true, keepLines: true, spacing: { before: 200, after: 100 },
    children: [new TextRun({ text: `${letter}. ${title}`, font: SERIF, size: BODY, italics: true })],
  });
}
function unnumbered(title, key) {
  TOC_ENTRIES.push({ key, label: "", title, level: 0, find: title.toUpperCase() });
  return new Paragraph({
    alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 300, after: 160 },
    children: [new TextRun({ text: title.toUpperCase(), font: SERIF, size: 24 })],
  });
}

// tables -------------------------------------------------------------------------------------
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const RULE = (sz) => ({ style: BorderStyle.SINGLE, size: sz, color: "000000" });
function tableCaption(title) {
  tableNo += 1;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 200, after: 0 },
      children: [new TextRun({ text: `TABLE ${ROMAN[tableNo - 1]}`, font: SERIF, size: SMALL })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 80 },
      children: [new TextRun({ text: title, font: SERIF, size: SMALL, smallCaps: true })] }),
  ];
}
function table(headers, rows, fracs, o = {}) {
  const total = o.width || TEXT_W;
  const w = fracs.map((f) => Math.floor(total * f));
  w[w.length - 1] += total - w.reduce((a, b) => a + b, 0);
  const align = o.align || headers.map((_, i) => (i === 0 ? AlignmentType.LEFT : AlignmentType.LEFT));
  const mk = (txt, i, isHead, isLast, bold) => new TableCell({
    width: { size: w[i], type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    borders: {
      top: isHead ? RULE(12) : NONE,
      bottom: isHead ? RULE(6) : (isLast ? RULE(12) : NONE),
      left: NONE, right: NONE,
    },
    children: [new Paragraph({
      alignment: align[i], spacing: { after: 0 }, keepNext: !isLast && !o.split,
      children: [new TextRun({ text: String(txt), font: o.mono && o.mono.includes(i) && !isHead ? MONO : SERIF,
        size: o.size || SMALL, bold: isHead || bold })],
    })],
  });
  const lastIdx = rows.length - 1;
  return new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: w,
    alignment: AlignmentType.CENTER,
    borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => mk(h, i, true, false)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true,
        children: r.map((c, i) => mk(c, i, false, ri === lastIdx, o.boldRows && o.boldRows.includes(ri))) })),
    ],
  });
}
const note = (text) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 160 },
  children: [new TextRun({ text, font: SERIF, size: TINY })] });

// figures -----------------------------------------------------------------------------------------
function imgSize(buf, file) {
  if (file.endsWith(".png")) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  return [894, 590]; // demo screenshots (jpg) were captured at 894 x 590
}
function figure(file, caption, widthPx = 560) {
  const p = path.join(FIG, file);
  figNo += 1;
  const out = [];
  if (fs.existsSync(p)) {
    const buf = fs.readFileSync(p);
    const [w, h] = imgSize(buf, file);
    out.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 160, after: 60 },
      children: [new ImageRun({ type: file.endsWith(".png") ? "png" : "jpg", data: buf,
        transformation: { width: widthPx, height: Math.round(widthPx * h / w) } })] }));
  }
  out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
    children: [new TextRun({ text: `Fig. ${figNo}. `, font: SERIF, size: SMALL }), new TextRun({ text: caption, font: SERIF, size: SMALL })] }));
  return out;
}
function figurePair(fileA, fileB, caption) {
  figNo += 1;
  const cell = (file) => {
    const buf = fs.readFileSync(path.join(FIG, file));
    const [w, h] = imgSize(buf, file);
    const wp = 290;
    return new TableCell({ width: { size: TEXT_W / 2, type: WidthType.DXA },
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE },
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({
        type: "jpg", data: buf, transformation: { width: wp, height: Math.round(wp * h / w) } })] })] });
  };
  return [
    new Table({ width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: [TEXT_W / 2, TEXT_W / 2],
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
      rows: [new TableRow({ cantSplit: true, children: [cell(fileA), cell(fileB)] })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 },
      children: [new TextRun({ text: `Fig. ${figNo}. `, font: SERIF, size: SMALL }), new TextRun({ text: caption, font: SERIF, size: SMALL })] }),
  ];
}

// equations and code -----------------------------------------------------------------------------
function equation(text) {
  eqNo += 1;
  return new Paragraph({
    tabStops: [{ type: TabStopType.CENTER, position: Math.floor(TEXT_W / 2) }, { type: TabStopType.RIGHT, position: TEXT_W }],
    spacing: { before: 100, after: 140 },
    children: [new TextRun({ text: "\t" + text, font: SERIF, size: BODY, italics: true }),
      new TextRun({ text: `\t(${eqNo})`, font: SERIF, size: BODY })],
  });
}
function codeBlock(lines) {
  return new Table({
    width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: [TEXT_W],
    rows: [new TableRow({ children: [new TableCell({
      width: { size: TEXT_W, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, fill: "F3F3F3" },
      margins: { top: 100, bottom: 100, left: 140, right: 140 },
      borders: { top: RULE(4), bottom: RULE(4), left: RULE(4), right: RULE(4) },
      children: lines.map((l) => new Paragraph({ spacing: { after: 0, line: 240 },
        children: [new TextRun({ text: l === "" ? " " : l, font: MONO, size: TINY })] })),
    })] })],
  });
}
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

// ===================================================================== numbers used in the text
const bs = S.by_strategy, be = S.by_embedder, bm = S.by_mode;
const cs = Object.fromEntries(S.chunk_stats.map((c) => [c.strategy, c]));
const spread = (o) => { const v = Object.values(o).map((x) => x["ndcg@k"]); return Math.max(...v) - Math.min(...v); };
const SPREAD_STRAT = spread(bs), SPREAD_MODE = spread(bm), SPREAD_EMB = spread(be);
const qt = (t, m) => (S.by_qtype_mode.find((r) => r.qtype === t && r.mode === m) || {})["recall@k"];
const goldBy = (t) => GOLD.filter((g) => g.type === t).length;
const docsMeta = { hdfc_optima_secure: { name: "HDFC ERGO my:Optima Secure", pages: 33 },
                   star_assure: { name: "Star Health Assure", pages: 20 } };
const totalPages = 53;
const best = S.best;
const mrl = S.mrl;
const rr = S.reranker;
const stRow = (m) => ST.rows.find((r) => r.mode === m);

// ===================================================================== cover page
const cover = [];
const C = (text, size, o = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: o.before || 0, after: o.after ?? 120 },
  children: [new TextRun({ text, font: SERIF, size, bold: o.bold, italics: o.italics })] });
cover.push(C("PES University, Bengaluru", 28, { bold: true, before: 1200 }));
cover.push(C("Department of Computer Science and Engineering (AI & ML)", 24, { after: 900 }));
cover.push(C("Mini Project Report", 24));
cover.push(C("UE24AM343AB5: Prompt Engineering and Optimization for Generative AI", 24, { after: 900 }));
cover.push(C("Clause-Level Retrieval over Health-Insurance Policy Wordings", 36, { bold: true, after: 80 }));
cover.push(C("A Comparative Analysis of Chunking Strategies and Embedding Models on RAG Retrieval", 24, { italics: true, after: 800 }));
cover.push(C("Team 10", 26, { bold: true, after: 120 }));
cover.push(table(["Name", "SRN", "Role"], [
  ["Ralph Ethan D’Souza", "PES2UG24AM131", "P1: Problem framing, scope and corpus"],
  ["Rishaan Deen", "PES2UG24AM134", "P2: System architecture and evaluation design"],
  ["Kushal Raju", "PES2UG24AM139", "P3: Benchmark results and analysis"],
  ["Sanshray Sathyan", "PES2UG24AM146", "P4: Decision matrix, cost and demo"],
], [0.30, 0.24, 0.46], { width: 7600, size: 21 }));
cover.push(C("B.Tech CSE (AI & ML), Semester 5", 22, { before: 700 }));
cover.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 900 }, children: [
  new TextRun({ text: "Code and data: ", font: SERIF, size: 22 }),
  new ExternalHyperlink({ link: REPO, children: [new TextRun({ text: REPO, font: SERIF, size: 22, color: "1155CC", underline: {} })] }),
] }));
cover.push(C("December 2026", 22));

// ===================================================================== abstract
const abstract = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: "ABSTRACT", font: SERIF, size: 24 })] }),
  P(`Retrieval-augmented generation (RAG) can only be as good as the passages its retriever returns, yet the two choices that most shape retrieval — how documents are cut into chunks and how those chunks are embedded — are usually made by convention. This project measures them on one deliberately narrow corpus: two Indian retail health-insurance policy wordings (${totalPages} pages, ${int(S.corpus.total_words)} words) that mix flowing prose with hard identifiers such as exclusion codes and rupee sub-limits. We benchmark four chunking strategies, five embedding configurations and four retrieval modes — ${S.n_configs} configurations — against a ${S.goldset.n}-question gold set whose labels are verbatim evidence spans rather than chunk identifiers, which makes strategies with different chunk boundaries comparable on one scale.`),
  P(`Parent–child chunking is best on average (nDCG@5 ${n(bs.parent_child["ndcg@k"])} against ${n(bs.fixed["ndcg@k"])} for fixed-size windows). Retrieval mode moves quality more than the embedding model (spreads of ${n(SPREAD_MODE)} against ${n(SPREAD_EMB)} nDCG@5): averaged over the grid, BM25 finds the evidence for ${pct(qt("exact-match", "sparse"), 0)}% of exact-match questions against ${pct(qt("exact-match", "dense"), 0)}% for dense retrieval, and the order reverses on paraphrased questions (${pct(qt("semantic", "sparse"), 0)}% against ${pct(qt("semantic", "dense"), 0)}%). Truncating a 768-dimensional encoder to 256 dimensions keeps ${n(mrl.naive_retention_pct, 1)}% of its quality for ${n(mrl.storage_saving_pct, 1)}% less storage. Cross-encoder re-ranking adds ${n(rr.ndcg_gain)} nDCG@5 at ${rr.latency_multiple}× the latency and gives the best single configuration (parent–child chunking, bge-small, hybrid retrieval with re-ranking: nDCG@5 ${n(best.ndcg)}, evidence found for ${stRow("hybrid_rerank").k} of ${ST.n} questions). At a single configuration with ${ST.n} questions these differences are trends rather than statistically significant results, and we report them as such.`),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { before: 120 }, children: [
    new TextRun({ text: "Keywords: ", font: SERIF, size: BODY, bold: true }),
    new TextRun({ text: "retrieval-augmented generation, text chunking, sentence embeddings, hybrid retrieval, reciprocal rank fusion, cross-encoder re-ranking, Matryoshka representation learning, insurance documents", font: SERIF, size: BODY }),
  ] }),
];

// ===================================================================== body
const body = [];
const add = (...xs) => xs.forEach((x) => (Array.isArray(x) ? body.push(...x) : body.push(x)));

// ---------------------------------------------------------------- I
add(section("Introduction"));
add(sub("Background"));
add(P(`A language model knows only what is in its weights. To answer questions about a particular set of documents, a system retrieves the passages most likely to contain the answer and hands them to the model with the question; this is retrieval-augmented generation (RAG) [1]. Because the model reasons only over what it is given, retrieval quality is the ceiling on the whole system. When retrieval returns the wrong passage the model rarely says so — it writes a fluent answer from the wrong text — and long or noisy contexts make this worse [17].`));
add(P(`Two decisions are made before a single question is asked. Documents must be **chunked**, because a whole policy embedded as one vector is an average of everything in it; and the chunks must be **embedded**, mapped to vectors whose distances stand in for meaning. Both are usually inherited from defaults — a 512-character splitter and whichever embedding model is convenient — rather than measured.`));
add(sub("Problem statement"));
add(P(`_Which combination of chunking strategy, embedding model and retrieval mode most reliably retrieves the clause that answers a policyholder's question, on documents where the answer is sometimes ordinary prose and sometimes a literal identifier?_`));
add(sub("Motivation"));
add(P(`Our Review 1 submission surveyed chunking and embedding across technical documentation in general. The feedback was that the scope was too broad to support a conclusive study, and that one or two closely related document types would give sharper findings. We narrowed to a single genre, retail health-insurance policy wordings, for a methodological reason. These documents interleave two kinds of language that stress retrieval in opposite directions. Definitions and conditions are prose: a user's question shares few words with the clause that answers it, so only semantic matching helps. Exclusion codes, sub-limits and waiting periods are literal strings such as _Excl02_, _Rs.15,000_ or _36 months_, where lexical matching is decisive. A corpus with only one kind of language would make the comparison between dense and lexical retrieval vacuous; this one makes it the central question. The stakes are also concrete: retrieving the wrong exclusion is the difference between a claim paid and a claim refused.`));
add(sub("Objectives"));
add(numbered([
  "Build a small, fully reproducible corpus of two public policy wordings and a gold set whose labels are verbatim evidence spans, verified against the text before every run.",
  "Implement four chunking strategies: fixed-size, recursive, semantic and parent–child.",
  "Benchmark five embedding configurations, including a controlled pair that isolates what Matryoshka training contributes to dimensionality truncation.",
  "Compare four retrieval modes on identical chunks: dense, BM25, hybrid fusion with Reciprocal Rank Fusion, and hybrid retrieval with cross-encoder re-ranking.",
  "Score every configuration with deterministic metrics and no language model in the scoring loop.",
  "Report a decision matrix that maps configuration to retrieval quality, index size and latency.",
  "Deliver an interactive demo that runs the same code as the benchmark.",
]));
add(sub("Research questions"));
add(bullets([
  "**RQ1:** Which chunking strategy retrieves policy clauses best, and why?",
  "**RQ2:** How much does the choice of embedding model matter, and what does truncating vectors to fewer dimensions cost?",
  "**RQ3:** How do dense, lexical and hybrid retrieval compare, and on which kinds of question does each one fail?",
  "**RQ4:** What does cross-encoder re-ranking add, and at what latency cost?",
]));
add(sub("Scope"));
add(Pplain(`**In scope:** single-answer factual questions over two policy wordings; four chunking strategies; five embedding configurations; four retrieval modes; ${S.n_configs} scored configurations; a local Streamlit demo.`));
add(Pplain(`**Out of scope, with reasons:** answer generation and its faithfulness (the study isolates retrieval, the stage that bounds everything after it); RAPTOR and late chunking (both need heavy offline pre-computation, discussed in Section X); scanned documents and table extraction (both PDFs are born-digital text); fine-tuning (every model is used as released); paid APIs (the pipeline runs locally on a CPU).`));
add(sub("Organisation of the report"));
add(P(`Section II reviews the literature. Section III describes the system design and Section IV the data. Section V gives the methodology and Section VI the implementation. Section VII covers the experimental setup and Section VIII the results. Section IX discusses them, Section X lists limitations and future work, and Section XI concludes. Team contributions, references and two appendices follow.`));

// ---------------------------------------------------------------- II
add(section("Literature Survey"));
add(sub("Retrieval-augmented generation"));
add(P(`Lewis et al. introduced retrieval-augmented generation, pairing a dense retriever with a sequence-to-sequence generator [1]. Liu et al. showed that models use information at the start and end of a long context far better than information in the middle [17], which makes it more important to retrieve a few precise passages than many loose ones.`));
add(sub("Chunking strategies"));
add(P(`Fixed-size windows, usually with overlap, are the cheapest segmentation and ignore structure entirely. Recursive splitting backs off through a hierarchy of separators — paragraph, line, sentence, word — so that cuts fall at the least damaging boundary. Semantic chunking embeds consecutive sentences and cuts where the distance between neighbours spikes, on the argument that a spike marks a change of topic; it pays for this with an embedding pass over every sentence before indexing. Parent–child (small-to-big) retrieval matches on small child spans and returns the larger parent passage, decoupling the unit that is searched from the unit that is read. Late chunking embeds a whole document with a long-context encoder before segmenting the token embeddings, so each chunk vector carries context from outside the chunk [3]. RAPTOR clusters chunks and recursively summarises them with a language model into a tree that supports multi-hop questions [2]. Across this family the trade-off is the same: retrieval quality is bought with pre-computation.`));
add(sub("Embedding models"));
add(P(`Sentence-BERT made bi-encoders practical for semantic search by embedding query and passage independently [10]. MiniLM distils large encoders into small fast ones [16]; the BGE family [11] and Arctic-Embed [12] are strong current open models, and MTEB benchmarks them across many tasks [6]. Matryoshka representation learning trains an encoder so that the first dimensions of a vector are themselves a usable embedding, allowing vectors to be truncated after generation [7]. Whether that training is necessary for a given model and corpus is an empirical question, which our controlled pair tests.`));
add(sub("Lexical, hybrid and re-ranked retrieval"));
add(P(`BM25 scores term overlap weighted by rarity, with length normalisation [9]; learned sparse models such as SPLADE extend the idea [14]. Dense and sparse rankings are often fused, but their scores live on incompatible scales, so Reciprocal Rank Fusion (RRF) combines them by rank position alone [8]. Cross-encoders read the query and passage together and are far more accurate than bi-encoders, but cannot use a pre-computed index, so they re-rank a short candidate list [13]. Late-interaction models such as ColBERT sit between the two [18]. FAISS provides exact and approximate nearest-neighbour search over dense vectors [15].`));
add(sub("Evaluation"));
add(P(`BEIR made zero-shot retrieval evaluation across heterogeneous corpora standard [5]. RAGAS scores RAG pipelines component by component, typically with a language model as judge [4]. Our Review 1 survey identified evaluator brittleness as a practical gap: judge-based pipelines time out, return malformed scores or vary between runs on local hardware. Benchmarks that average over many corpora also say little about which configuration suits one specific genre.`));
add(sub("Summary and research gap"));
add(P(`Table I summarises the closest prior work and what each leaves open for this project.`));
add(tableCaption("Closest prior work"));
add(table(["Work", "What it does", "What it leaves open for us"], [
  ["RAPTOR [2]", "Recursive summary tree over clustered chunks", "Heavy offline pre-compute; no clause-level evaluation"],
  ["Late chunking [3]", "Context-aware chunk embeddings", "Needs a long-context encoder; not compared with hybrid retrieval"],
  ["RAGAS [4]", "Component-wise RAG evaluation with an LLM judge", "Non-deterministic; brittle on local hardware"],
  ["BEIR [5], MTEB [6]", "Broad retrieval and embedding benchmarks", "Averages over corpora; no guidance for one genre"],
  ["Matryoshka [7]", "Embeddings that can be truncated", "Whether the training is needed on a given corpus"],
  ["RRF [8]", "Rank-based fusion of retrievers", "When hybrid retrieval pays off, by question type"],
], [0.20, 0.38, 0.42]));
add(P(`Three gaps follow. Chunking strategies with different boundaries are rarely compared on a common label, because chunk identifiers do not transfer between them. The benefit of hybrid retrieval is rarely broken down by the kind of question being asked. And the cost of each stage — index size and latency — is rarely reported next to its quality.`));

// ---------------------------------------------------------------- III
add(section("System Design"));
add(sub("Architecture"));
add(P(`Fig. 1 shows the pipeline. One extraction pass turns each PDF into cleaned text. For each chunking strategy, one chunk set is built and indexed twice — as dense vectors in FAISS and as tokens in a BM25 index — so the two retrievers always search identical units. Their rankings are fused with RRF, and an optional cross-encoder re-ranks the fused candidates. Scoring is separate from retrieval and uses the same gold labels for every configuration.`));
add(figure("fig0_architecture.png", "System pipeline. The dense and sparse branches index the same chunk set and are fused on rank, not score; re-ranking is an optional final stage.", 590));
add(sub("Components"));
add(bullets([
  "**Ingest.** Extracts each PDF with PyMuPDF, removes page furniture and rejoins hyphenated words.",
  "**Chunkers.** Four strategies that return, for each chunk, the text that is searched and the text that is returned (these differ only for parent–child).",
  "**Embedders.** Five encoder configurations behind one interface, with an on-disk vector cache.",
  "**Dense and sparse indexes.** FAISS exact inner-product search over normalised vectors, and BM25.",
  "**Fusion and re-ranking.** Reciprocal Rank Fusion over 30 candidates from each retriever, and a cross-encoder that re-scores the fused list.",
  "**Scorer.** Evidence-span relevance and five metrics, with no language model involved.",
  "**Benchmark.** Verifies the gold set, runs the full grid and writes per-query and aggregate results.",
  "**Demo.** A Streamlit application that imports the same modules as the benchmark.",
]));
add(sub("Design decisions"));
add(bullets([
  "**Evidence spans, not chunk IDs.** Each strategy cuts the text differently, so a chunk identifier under one strategy has no counterpart under another. Labelling answers with verbatim text makes every strategy comparable on one scale.",
  "**Chunking must not move.** Semantic chunk boundaries are always computed with MiniLM, never with the model under test; otherwise changing the embedder would also change the chunks and the two factors would be confounded.",
  "**No duplicate measurements.** BM25 does not use embeddings, so it is run once per chunking strategy rather than once per embedding model.",
  "**Rank, not score.** Hybrid retrieval fuses ordinal ranks, because cosine similarities and BM25 weights cannot be meaningfully averaged.",
  "**One result per clause.** Parent–child retrieval collapses results to unique parents, because returning the same clause several times does not give a reader more evidence.",
  "**Deterministic, local, free.** No metric calls a language model, nothing calls a paid API, and everything runs on a CPU, so the benchmark can be rerun anywhere.",
]));

// ---------------------------------------------------------------- IV
add(section("Data Collection and Preparation"));
add(sub("Corpus"));
add(P(`The corpus is two complete retail health-insurance policy wordings from two different Indian insurers: HDFC ERGO my:Optima Secure and Star Health Assure. Both are public documents distributed by the insurers. Using two insurers rather than one keeps the genre homogeneous while ensuring that results are not an artefact of a single document's typesetting or house style. Table II lists the documents and the gold questions drawn from each.`));
add(tableCaption("Corpus by document, with gold questions by type"));
{
  const by = (doc, t) => GOLD.filter((g) => g.doc === doc && g.type === t).length;
  const rows = S.corpus.documents.map((d) => [docsMeta[d.doc_id].name, docsMeta[d.doc_id].pages, int(d.words), d.sections_detected,
    by(d.doc_id, "exact-match"), by(d.doc_id, "semantic"), by(d.doc_id, "multi-hop"), GOLD.filter((g) => g.doc === d.doc_id).length]);
  rows.push(["Total", totalPages, int(S.corpus.total_words), S.corpus.documents.reduce((a, d) => a + d.sections_detected, 0),
    goldBy("exact-match"), goldBy("semantic"), goldBy("multi-hop"), GOLD.length]);
  add(table(["Document", "Pages", "Words", "Headings", "Exact", "Semantic", "Multi-hop", "Questions"], rows,
    [0.30, 0.08, 0.10, 0.11, 0.09, 0.11, 0.11, 0.10], { boldRows: [rows.length - 1] }));
}
add(note("Headings: numbered clause headings detected in the extracted text."));
add(sub("Text extraction and cleaning"));
add(P(`Each PDF is read with PyMuPDF. The cleaning stage removes running headers and footers, page numbers, registration and identification lines, toll-free numbers and bare URLs, and rejoins words hyphenated across line breaks. Typographic characters are normalised later, in the scoring step, which maps ligatures, dashes and quotation marks to ASCII before any text is compared. That step is not cosmetic: the Star Health PDF emits the _fi_ and _fl_ ligatures as single characters (211 and 14 occurrences in its extracted text), so a literal search for a word such as _specified_ fails silently against the raw text.`));
add(sub("Gold set"));
add(P(`The gold set has ${S.goldset.n} questions. They were drafted from the two policy documents with the assistance of a language model, phrased the way a policyholder would ask rather than in the clause's own wording, and each was checked against the source text. Every question carries one or more **evidence spans**: phrases taken verbatim from the policy that answer it. A retrieved chunk counts as relevant if it contains one of them. Before every benchmark run, every span is matched against the document the question names; if any span cannot be found, the run stops rather than scoring that question as a silent failure. Table III summarises the corpus and gold set.`));
add(tableCaption("Corpus and gold-set statistics"));
{
  const ev = GOLD.reduce((a, g) => a + g.evidence.length, 0) / GOLD.length;
  add(table(["", "Value"], [
    ["Documents / pages", `2 / ${totalPages}`],
    ["Words / characters of extracted text", `${int(S.corpus.total_words)} / ${int(S.corpus.total_chars)}`],
    ["Ligature characters in extracted text", "225 (Star Health: 211 fi, 14 fl; HDFC: none)"],
    ["Gold questions", `${S.goldset.n}`],
    ["Question types", `${goldBy("exact-match")} exact-match (${(100 * goldBy("exact-match") / GOLD.length).toFixed(0)}%), ${goldBy("semantic")} semantic (${(100 * goldBy("semantic") / GOLD.length).toFixed(0)}%), ${goldBy("multi-hop")} multi-hop (${(100 * goldBy("multi-hop") / GOLD.length).toFixed(0)}%)`],
    ["Evidence spans per question (mean)", ev.toFixed(2)],
    ["Scored configurations / per-query records", `${S.n_configs} / ${int(S.n_configs * S.goldset.n)}`],
    ["Additional demo-only questions (not scored)", `${DEMO.length}`],
  ], [0.42, 0.58]));
}
add(sub("Question types"));
add(P(`Each question is tagged with the kind of evidence that answers it, so that every result can be split by failure mode:`));
add(bullets([
  "**exact-match** — the answer turns on an identifier or amount (an exclusion code, a rupee limit, a percentage).",
  "**semantic** — the question paraphrases a clause and shares little vocabulary with it.",
  "**multi-hop** — the answer requires connecting a definition with a benefit or condition elsewhere in the policy.",
]));
add(tableCaption("One gold question of each type"));
{
  const ex = ["Q04", "Q01", "Q11"].map((id) => GOLD.find((g) => g.qid === id));
  add(table(["Type", "Question", "Evidence span", "Document"], ex.map((g) => [g.type, g.question, `“${g.evidence[0]}”`, docsMeta[g.doc].name]),
    [0.14, 0.42, 0.24, 0.20]));
}

// ---------------------------------------------------------------- V
add(section("Methodology"));
add(sub("Chunking strategies"));
add(bullets([
  "**Fixed-size.** A 512-character window with 64 characters of overlap. Structure is ignored; this is the baseline.",
  "**Recursive.** Splits on paragraph, then line, then sentence, then word, backing off only while a piece exceeds 512 characters, then re-applies a 64-character overlap between neighbours.",
  "**Semantic.** Splits the text into sentences, embeds each with MiniLM, and cuts wherever the cosine distance between consecutive sentences reaches the 90th percentile, subject to a minimum of 200 and a maximum of 1,200 characters per chunk.",
  "**Parent–child.** Splits the text at numbered clause headings into parents (hard-split at 2,400 characters), then windows each parent into 320-character children with 48 characters of overlap. Each child is prefixed with its parent's heading. Children are embedded and searched; the parent is returned.",
]));
add(tableCaption("Segmentation output per strategy"));
add(table(["Strategy", "Chunks", "Mean chars", "Median chars", "Searched unit (mean chars)", "Relevant units / question", "Build time (s)"],
  ["fixed", "recursive", "semantic", "parent_child"].map((k) => [nice(k), int(cs[k].n_chunks), Math.round(cs[k].mean_chunk_chars),
    Math.round(cs[k].median_chunk_chars), Math.round(cs[k].mean_retrieval_unit_chars), n(cs[k].mean_relevant_chunks_per_q, 2), n(cs[k].chunking_time_s, 2)]),
  [0.16, 0.10, 0.12, 0.13, 0.18, 0.17, 0.14]));
add(note("For parent–child, the searched unit is the child and the mean/median columns describe the returned parent. Relevant units are counted after collapsing children to their parent."));
add(sub("Embedding configurations"));
add(P(`Table VI lists the five configurations. The last two form a controlled pair: both truncate a 768-dimensional encoder to its first 256 dimensions and re-normalise, so they produce identically sized indexes, but only the arctic model was trained to be truncated. Any gap between them isolates what Matryoshka training contributes. Models that expect a query instruction receive it on the query side only.`));
add(tableCaption("Embedding configurations"));
{
  const ix = (e) => { const r = S.decision_matrix; return null; };
  add(table(["Configuration", "Model", "Dimensions", "Parameters (approx.)", "Truncation"], [
    ["MiniLM-L6", "sentence-transformers/all-MiniLM-L6-v2", "384", "22 M", "—"],
    ["bge-small", "BAAI/bge-small-en-v1.5", "384", "33 M", "—"],
    ["bge-base", "BAAI/bge-base-en-v1.5", "768", "109 M", "—"],
    ["bge-base → 256d", "BAAI/bge-base-en-v1.5", "256", "109 M", "naive (not trained for it)"],
    ["arctic → 256d", "Snowflake/snowflake-arctic-embed-m-v1.5", "256", "109 M", "Matryoshka-trained"],
  ], [0.17, 0.37, 0.12, 0.15, 0.19]));
}
add(sub("Retrieval and fusion"));
add(P(`**Dense** retrieval uses a FAISS flat inner-product index over L2-normalised vectors, which is exact cosine similarity; at this corpus size an approximate index would add error without a useful speed gain. **BM25** scores the same units, tokenised into lower-case alphanumeric terms. **Hybrid** retrieval takes 30 candidates from each and fuses them with Reciprocal Rank Fusion, which discards score magnitudes and uses rank position only:`));
add(equation("RRF(d) = Σ r ∈ {dense, BM25}  1 / (k + rank_r(d)),   k = 60"));
add(P(`**Hybrid with re-ranking** passes the fused candidates, collapsed to unique parents, to the ms-marco-MiniLM-L-6-v2 cross-encoder, which scores each query–passage pair jointly; the five highest-scoring passages are returned. For parent–child chunking, every mode first fetches extra candidates and keeps only the best-ranked child of each parent.`));
add(sub("Evaluation protocol and metrics"));
add(P(`A retrieved unit is relevant if, after normalisation (lower case, collapsed whitespace, ligatures and dashes mapped to ASCII), it contains any of the question's evidence spans. With rel(i) = 1 if the unit at rank _i_ is relevant, and _R_ the number of distinct relevant units in the whole index, we report, at _k_ = 5:`));
add(bullets([
  "**Success@5** — 1 if any of the top five units is relevant, else 0. This is the headline: a generator needs the answer to be present once.",
  "**Coverage@5** — the fraction of all _R_ relevant units that appear in the top five.",
  "**Hit@1** — 1 if the first unit is relevant.",
  "**MRR** — the reciprocal rank of the first relevant unit.",
  "**nDCG@5** — discounted cumulative gain with binary gains, normalised by the ideal ranking:",
]));
add(equation("nDCG@5 = Σ i=1..5  rel(i) / log₂(i + 1)  ÷  Σ i=1..min(R,5)  1 / log₂(i + 1)"));
add(P(`Computing _R_ across the whole index, rather than from the units that happened to be retrieved, matters here: the same evidence can sit in one unit under one strategy and several under another, and normalising by the retrieved count would reward whichever strategy fragments the evidence most. We also record mean query latency (wall-clock time of one retrieval call, including query encoding and any re-ranking) and vector index size.`));
add(sub("Experimental controls"));
add(P(`Four controls keep the grid interpretable: semantic chunk boundaries are fixed with MiniLM; BM25 is evaluated once per strategy; parent–child results and relevance counts are collapsed to unique parents; and the gold set is verified against the corpus at the start of every run. The third control was added after a first run produced an implausible result, described in Section VIII-G.`));
add(sub("Statistics"));
add(P(`Headline rates at a fixed configuration are given with 95% Wilson intervals. When two retrieval modes are compared on the same ${S.goldset.n} questions, they are compared with an exact two-sided McNemar test on per-question success; we report the counts of questions only one mode got right as (_n₁₀_, _n₀₁_). Means over the grid average many configurations and are not tested for significance.`));

// ---------------------------------------------------------------- VI
add(section("Implementation"));
add(sub("Repository structure"));
add(P(`Table VII lists the main modules. All code, the corpus, the gold set, every measured result, the demo and the IEEE paper are in the public repository at ${REPO}.`));
add(tableCaption("Main modules of the repository"));
add(table(["File", "Purpose"], [
  ["src/ingest.py", "PDF to cleaned text"],
  ["src/chunkers.py", "Fixed-size, recursive, semantic and parent–child chunking"],
  ["src/embedders.py", "Encoder registry, truncation and re-normalisation, vector cache"],
  ["src/retrievers.py", "FAISS dense search, BM25, RRF fusion, parent collapse, cross-encoder re-ranking"],
  ["src/metrics.py", "Evidence normalisation and matching; Success, Coverage, Hit@1, MRR, nDCG"],
  ["src/benchmark.py", "Gold-set verification and the full experimental grid"],
  ["src/summarise.py, src/figures.py", "Aggregate results and charts"],
  ["app.py", "Streamlit demo"],
  ["data/goldset.json", "The 50 benchmark questions with evidence spans"],
  ["data/demo_questions.json", "18 additional real-world questions used only by the demo"],
  ["results/", "benchmark_results.csv (64 rows), per_query.csv (3,200 rows), summary.json"],
  ["run_all.py", "Rebuilds the pipeline end to end"],
], [0.34, 0.66], { mono: [0] }));
add(sub("Ingestion"));
add(P(`ingest.py reads every page with PyMuPDF's text extraction, joins the pages, rejoins hyphenated line breaks, drops lines that match the noise patterns and collapses runs of blank lines. It also counts numbered clause headings for each document (Table II); the parent–child chunker uses its own heading pattern to find parents and falls back to paragraph blocks if a document has fewer than three.`));
add(sub("Chunkers"));
add(P(`chunkers.py returns every chunk as a record holding both the text that is searched and the text that is returned, plus a parent identifier for parent–child children. Keeping the two texts separate is what lets one retriever serve all four strategies and lets parent–child return a whole clause while matching on a 320-character child.`));
add(sub("Embedders and caching"));
add(P(`embedders.py wraps sentence-transformers. Truncated configurations keep the first 256 dimensions and re-normalise to unit length, which truncation requires to remain meaningful under cosine similarity. Document vectors are cached on disk under a hash of the model name and the exact text list, so rerunning the grid after a change to retrieval or scoring costs no embedding time.`));
add(sub("Retrievers"));
add(P(`retrievers.py builds the FAISS and BM25 indexes over the same units, implements the four modes and the RRF fusion of Eq. (1), and collapses parent–child results to unique parents before returning or re-ranking them, so that the cross-encoder's budget covers distinct clauses rather than several children of one clause.`));
add(sub("Scoring and gold-set verification"));
add(P(`metrics.py normalises text and evidence identically and implements the metrics of Section V-D. benchmark.py first verifies that every gold question's evidence occurs in the document it names and stops with an error if any does not; it then builds the chunk sets, counts relevant units for each question, and runs the grid, writing one row per configuration and one row per question.`));
add(sub("Demo application"));
add(P(`app.py is a Streamlit application with three views. _Ask a question_ lets a user choose the chunking strategy, embedding model, retrieval mode and number of results, then shows the retrieved clauses, whether the gold evidence was found and at which rank, latency and index size; for parent–child it also shows the small child that matched. _Compare retrieval modes_ runs one question through all four modes automatically and shows which find the evidence. _Benchmark results_ shows the decision matrix and charts. A dropdown offers the gold questions and ${DEMO.length} additional real-world questions; the excerpt shown under each result is a quoted extract of the top clause, not a generated answer.`));

// ---------------------------------------------------------------- VII
add(section("Experimental Setup"));
add(Pplain(`**Hardware.** All experiments ran on a laptop with a 13th Gen Intel Core i7-13650HX CPU and 24 GB of RAM under Windows 11, using a CPU-only PyTorch build. No GPU was used.`));
add(Pplain(`**Software.** Python 3.12.10, PyTorch 2.15.0 (CPU), sentence-transformers 6.3.0, transformers 5.23.0, faiss-cpu 1.16.0, rank-bm25 0.2.2, PyMuPDF 2.1, pandas 3.1.1 and Streamlit 1.67.0.`));
add(Pplain(`**Models.** The five encoders of Table VI and the cross-encoder ms-marco-MiniLM-L-6-v2, all used as released, with no fine-tuning and no paid API.`));
add(Pplain(`**Scale and cost.** Table VIII summarises the runs.`));
add(tableCaption("Benchmark runs"));
add(table(["Step", "Unit", "Count", "Cost"], [
  ["Extraction", "pages", `${totalPages}`, "seconds"],
  ["Chunking", "strategies", "4", `≤ ${Math.max(...S.chunk_stats.map((c) => c.chunking_time_s)).toFixed(2)} s each`],
  ["Indexed units", "chunks (fixed / recursive / semantic / parent–child)", "605 / 631 / 291 / 1,124", "—"],
  ["Embedding", "encoder × chunk set", "20", "cached on disk after first run"],
  ["Configurations", "strategy × encoder × mode", `${S.n_configs}`, "—"],
  ["Retrieval calls", "questions × configurations", int(S.n_configs * S.goldset.n), `mean ${n(bm.sparse.mean_latency_ms, 0)}–${n(bm.hybrid_rerank.mean_latency_ms, 0)} ms per query by mode`],
  ["Re-ranking", "candidates per query", "30", `mean ${n(rr.latency_ms, 0)} ms per query`],
], [0.18, 0.36, 0.22, 0.24]));

// ---------------------------------------------------------------- VIII
add(section("Results"));
add(P(`Unless stated otherwise, each figure is a mean over the configurations named. Means for a chunking strategy or an embedding model average the dense, hybrid and re-ranked modes; BM25 appears separately because it does not use embeddings.`));
add(sub("Chunking strategy (RQ1)"));
add(tableCaption("Retrieval quality by chunking strategy"));
{
  const order = Object.entries(bs).sort((a, b) => b[1]["ndcg@k"] - a[1]["ndcg@k"]);
  add(table(["Strategy", "Success@5", "Coverage@5", "Hit@1", "MRR", "nDCG@5"],
    order.map(([k, v]) => [nice(k), n(v["recall@k"]), n(v["coverage@k"]), n(v["hit@1"]), n(v.mrr), n(v["ndcg@k"])]),
    [0.24, 0.15, 0.15, 0.15, 0.15, 0.16], { boldRows: [0] }));
}
add(note("Means over five encoders and three embedding-based modes."));
add(P(`Parent–child chunking leads on every metric except Hit@1 and MRR, where it is level with the best, reaching nDCG@5 ${n(bs.parent_child["ndcg@k"])} against ${n(bs.fixed["ndcg@k"])} for fixed-size windows, a spread of ${n(SPREAD_STRAT)}. Its advantage is largest on Coverage@5 (${n(bs.parent_child["coverage@k"])} against ${n(bs.fixed["coverage@k"])}): because it returns whole clauses, the evidence is usually concentrated in one returned unit instead of being split across neighbouring windows. Fig. 2 breaks the comparison down by retrieval mode; parent–child is the best strategy under every mode.`));
add(figure("fig1_strategy_by_mode.png", "nDCG@5 by chunking strategy and retrieval mode. The dashed line is BM25 alone."));
add(P(`Fig. 3 shows why the strategies behave differently. Fixed-size windows are almost all exactly 512 characters. Recursive chunks cluster near the budget but trail downward. Semantic chunks are the broadest by far, spanning roughly 300 to 1,400 characters between the tenth and ninetieth percentiles, because the strategy is indifferent to length. Parent–child children are the smallest and tightest. A retriever over semantic chunks must compare a short definition against a thousand-character condition on the same similarity scale; parent–child avoids the problem by matching on uniformly small units and reading from whole clauses.`));
add(figure("fig7_chunk_sizes.png", "Chunk-size distributions. For parent–child, the indexed child is plotted, not the returned parent."));
add(sub("Embedding models and Matryoshka truncation (RQ2)"));
add(tableCaption("Retrieval quality by embedding configuration"));
{
  const order = Object.entries(be).sort((a, b) => b[1]["ndcg@k"] - a[1]["ndcg@k"]);
  add(table(["Configuration", "Success@5", "MRR", "nDCG@5", "Index (MB, mean)", "Latency (ms)"],
    order.map(([k, v]) => [nice(k), n(v["recall@k"]), n(v.mrr), n(v["ndcg@k"]), n(v.index_mb, 2), n(v.mean_latency_ms, 0)]),
    [0.26, 0.14, 0.12, 0.14, 0.18, 0.16]));
}
add(note("Means over four chunking strategies and three embedding-based modes. Latency includes re-ranking where used."));
add(P(`The embedding model matters far less than the chunking strategy or the retrieval mode: the five configurations span only ${n(SPREAD_EMB)} nDCG@5. The best is the Matryoshka-trained arctic encoder truncated to 256 dimensions (${n(be.arctic_mrl_256["ndcg@k"])}), level with full 768-dimensional bge-base (${n(be.bge_base["ndcg@k"])}) at a third of the index size. MiniLM, the smallest model, is lowest (${n(be.minilm["ndcg@k"])}).`));
add(figure("fig2_embedders.png", "nDCG@5 by embedding configuration under dense and hybrid retrieval."));
add(tableCaption("The Matryoshka controlled pair (hybrid RRF retrieval)"));
add(table(["Configuration", "Dimensions", "Index (MB)", "nDCG@5", "Relative to bge-base (768d)"], [
  ["bge-base", "768", n(mrl.bge_base_768.index_mb, 2), n(mrl.bge_base_768.ndcg), "100%"],
  ["bge-base → 256d (naive)", "256", n(mrl.bge_base_256_naive.index_mb, 2), n(mrl.bge_base_256_naive.ndcg), `${n(mrl.naive_retention_pct, 1)}%`],
  ["arctic → 256d (Matryoshka)", "256", n(mrl.arctic_256_true_mrl.index_mb, 2), n(mrl.arctic_256_true_mrl.ndcg), `${n(mrl.true_mrl_vs_bge768_pct, 1)}%`],
], [0.30, 0.14, 0.14, 0.14, 0.28]));
add(P(`Truncating bge-base, a model never trained for truncation, to 256 dimensions keeps ${n(mrl.naive_retention_pct, 1)}% of its nDCG@5 for ${n(mrl.storage_saving_pct, 1)}% less storage. The Matryoshka-trained encoder at the same size reaches ${n(mrl.true_mrl_vs_bge768_pct, 1)}%. On this corpus truncation is close to free even without the training designed to make it so, which means it is worth testing on any encoder before provisioning a larger index. Fig. 4 plots the storage–quality frontier.`));
add(figure("fig3_cost_quality.png", "Vector index size against nDCG@5 under hybrid RRF retrieval.", 430));
add(sub("Retrieval mode and question type (RQ3)"));
add(tableCaption("Retrieval quality by retrieval mode"));
add(table(["Mode", "Success@5", "Hit@1", "MRR", "nDCG@5", "Latency (ms)"],
  ["hybrid_rerank", "hybrid_rrf", "dense", "sparse"].map((m) => [nice(m), n(bm[m]["recall@k"]), n(S.hit1_by_mode[m]), n(bm[m].mrr), n(bm[m]["ndcg@k"]), n(bm[m].mean_latency_ms, 0)]),
  [0.26, 0.14, 0.13, 0.13, 0.15, 0.19], { boldRows: [0] }));
add(P(`Retrieval mode is the largest factor in the grid, spanning ${n(SPREAD_MODE)} nDCG@5. Hybrid fusion improves on either retriever alone, and re-ranking improves on fusion. Table XIII splits Success@5 by question type, which is where the corpus choice pays off.`));
add(tableCaption("Success@5 by question type and retrieval mode"));
add(table(["Question type", "n", "Dense", "BM25", "Hybrid RRF", "Hybrid + re-rank"],
  ["exact-match", "semantic", "multi-hop"].map((t) => [t, goldBy(t), n(qt(t, "dense"), 2), n(qt(t, "sparse"), 2), n(qt(t, "hybrid_rrf"), 2), n(qt(t, "hybrid_rerank"), 2)]),
  [0.22, 0.08, 0.15, 0.15, 0.18, 0.22]));
add(note("Means over all configurations of each mode."));
add(P(`Dense and lexical retrieval fail on different questions. On exact-match questions, BM25 finds the evidence ${pct(qt("exact-match", "sparse"), 0)}% of the time and dense retrieval ${pct(qt("exact-match", "dense"), 0)}%. On semantic questions the order reverses: dense ${pct(qt("semantic", "dense"), 0)}%, BM25 ${pct(qt("semantic", "sparse"), 0)}%. Hybrid retrieval inherits much of both, and re-ranking is best on semantic questions (${pct(qt("semantic", "hybrid_rerank"), 0)}%). On a prose-only corpus this crossover could not appear, and hybrid retrieval would be mostly overhead. The three multi-hop questions are too few to interpret on their own.`));
add(figure("fig6_question_type.png", "Success@5 by question type and retrieval mode."));
add(sub("Re-ranking and its cost (RQ4)"));
add(P(`Cross-encoder re-ranking adds ${n(rr.ndcg_gain)} nDCG@5 and ${n(rr.hit1_gain)} Hit@1 over hybrid fusion, but multiplies query latency by ${rr.latency_multiple}, from ${n(bm.hybrid_rrf.mean_latency_ms, 0)} ms to ${n(rr.latency_ms, 0)} ms (Fig. 7). Most of its gain is in ordering: it moves evidence that fusion had already retrieved to the top of the list. Whether that is worth paying for is an application decision. For looking up an insurance exclusion, where a wrong answer has financial consequences, it is; for high-traffic autocomplete it is not.`));
add(figure("fig4_latency.png", "Mean query latency by retrieval stage.", 420));
add(sub("The best configuration, with uncertainty"));
add(P(`The best configuration in the grid is ${nice(best.strategy)} chunking with ${nice(best.embedder)} embeddings under ${nice(best.mode).toLowerCase()} retrieval: nDCG@5 ${n(best.ndcg)}, MRR ${n(best.mrr)}, a ${n(best.index_mb, 2)} MB index and ${n(best.latency_ms, 0)} ms per query. Table XIV compares the four modes at this configuration on the same ${ST.n} questions.`));
add(tableCaption("Modes compared at parent–child + bge-small"));
add(table(["Mode", "Evidence found", "Success@5 [95% CI]", "vs dense (n₁₀, n₀₁)", "McNemar p"],
  ["dense", "sparse", "hybrid_rrf", "hybrid_rerank"].map((m) => {
    const r = stRow(m);
    return [nice(m), `${r.k} / ${ST.n}`, `${r.rate.toFixed(1)} [${r.lo.toFixed(0)}, ${r.hi.toFixed(0)}]`,
      m === "dense" ? "—" : `(${r.n10}, ${r.n01})`, m === "dense" ? "—" : n(r.p, 3)];
  }), [0.22, 0.16, 0.24, 0.20, 0.18]));
add(note("Values in %. n₁₀: questions only this mode got right; n₀₁: questions only dense got right. The BM25 row uses the parent–child BM25 index."));
add(P(`Re-ranking finds the evidence for ${stRow("hybrid_rerank").k} of ${ST.n} questions against ${stRow("dense").k} for dense retrieval, winning ${stRow("hybrid_rerank").n10} questions and losing ${stRow("hybrid_rerank").n01} (p = ${n(stRow("hybrid_rerank").p, 3)}). At this one configuration the dense–lexical crossover rests on few questions: on exact-match questions BM25 finds ${ST["crossover_exact-match"].bm25} of ${ST["crossover_exact-match"].n} and dense ${ST["crossover_exact-match"].dense}; on semantic questions dense finds ${ST.crossover_semantic.dense} of ${ST.crossover_semantic.n} and BM25 ${ST.crossover_semantic.bm25}. None of these differences is significant at p < 0.05 with ${ST.n} questions. The pattern is consistent across the grid (Tables XII and XIII), but we report it as a trend, not as an established effect.`));
add(sub("Decision matrix"));
add(P(`Fig. 8 is the practical deliverable: nDCG@5 for every chunking strategy and embedding configuration under hybrid RRF retrieval, from which a configuration can be chosen at a given storage or latency budget. The colour scale spans the observed range so that differences are visible; Table XII gives the values without re-ranking.`));
add(figure("fig5_decision_matrix.png", "Decision matrix: nDCG@5 by chunking strategy and embedding configuration (hybrid RRF retrieval)."));
add(sub("A correction to the parent–child scoring"));
add(P(`Our first scoring of the grid counted every child of a relevant parent as a separate relevant unit. Under parent–child chunking that produced 14.1 relevant units per question against about 2.2 for the other strategies, which inflated that strategy's ideal ranking, depressed its nDCG@5 to 0.454 and made it look like the worst strategy. Collapsing both retrieval and relevance counting to unique parents — which is what the strategy means, since returning one clause several times does not give a reader more evidence — brought it to ${(cs.parent_child.mean_relevant_chunks_per_q).toFixed(2)} relevant units per question and made it the best strategy (${n(bs.parent_child["ndcg@k"])}). We caught the error because the benchmark reports relevant units per question for every strategy, and a seven-fold difference is a bug signal rather than a finding.`));
add(sub("Error analysis"));
add(P(`No question was missed by every configuration, but six were missed by most of them (Table XV).`));
add(tableCaption("Hardest questions by mean Success@5 over all configurations"));
add(table(["ID", "Type", "Document", "Success", "Question"],
  S.hardest.map((h) => [h.qid, h.type, h.doc.startsWith("hdfc") ? "HDFC" : "Star", n(h.success, 2), h.question]),
  [0.07, 0.12, 0.09, 0.10, 0.62]));
add(P(`Every entry is a semantic question: mean Success@5 is ${n(S.success_by_qtype["exact-match"], 2)} for exact-match questions, ${n(S.success_by_qtype["multi-hop"], 2)} for multi-hop and ${n(S.success_by_qtype.semantic, 2)} for semantic. The three worst cases also share a structural property. The cataract evidence is a bare line in a list of disease names, and the grace-period and cumulative-bonus evidence sits in the tabular summary sheet at the front of the Star Health policy. In each case the answer is a short phrase surrounded by other short phrases, with little connected prose to give a chunk its topic. This is the table-handling problem our Review 1 survey listed as an open gap, appearing even in a corpus chosen to be text-first.`));
add(sub("A qualitative case"));
add(P(`Question Q04 asks: “What does exclusion code Excl02 cover?” The evidence is the HDFC clause carrying the code Excl02 (the specified-disease waiting period). Table XVI shows what parent–child chunking with bge-small returns.`));
add(tableCaption("Top five results for Q04"));
add(table(["Rank", "Dense only", "Hybrid RRF"], [
  ["1", "HDFC: Investigation & Evaluation, Code Excl04", "Star: new-born cover clause citing Star’s own “Code-Excl 02”"],
  ["2", "HDFC: Change-of-Gender treatments, Code Excl07", "Star: dispute and arbitration clause"],
  ["3", "Star: new-born cover clause citing “Code-Excl 02”", "HDFC: waiting periods, containing Excl02 (evidence)"],
  ["4", "Star: Maternity, Code Excl 18", "Star: exclusion for EECP and related therapies"],
  ["5", "Star: rest cure and respite care exclusion", "HDFC: list of specified diseases (continued)"],
], [0.08, 0.46, 0.46]));
add(P(`Dense retrieval returns plausible neighbours — other exclusions with other codes — but never the clause that defines Excl02: the embedding has no useful representation of the literal string. Hybrid retrieval places the correct HDFC clause at rank 3 because BM25 matches the identifier exactly. Its rank-1 result is also instructive: a Star Health clause that mentions _that insurer's_ Code-Excl 02, which is a different exclusion. Codes are not unique across policies, so a production system should filter by policy before retrieving. Fig. 9 shows the same query in the demo.`));
add(figurePair("demo_backup/2_excl02_dense_FAILS.jpg", "demo_backup/3_excl02_hybrid_found.jpg",
  "The Q04 query in the demo (parent–child, bge-small). Left: dense retrieval, evidence not found. Right: hybrid RRF, evidence found."));
add(sub("Summary of findings"));
add(numbered([
  `Parent–child chunking is best on average (nDCG@5 ${n(bs.parent_child["ndcg@k"])}, fixed-size ${n(bs.fixed["ndcg@k"])}), mainly because it returns whole clauses while matching on small spans.`,
  `Retrieval mode spans ${n(SPREAD_MODE)} nDCG@5, chunking ${n(SPREAD_STRAT)} and the embedding model only ${n(SPREAD_EMB)}.`,
  `Dense and lexical retrieval fail on different questions: BM25 leads on exact-match questions and dense retrieval on paraphrases; hybrid retrieval combines the two.`,
  `Truncating vectors to 256 dimensions keeps about 99% of quality for two-thirds less storage, with or without Matryoshka training.`,
  `Re-ranking adds ${n(rr.ndcg_gain)} nDCG@5 for ${rr.latency_multiple}× the latency and gives the best configuration (${n(best.ndcg)}); at one configuration with ${ST.n} questions its gain over dense retrieval is a trend (p = ${n(stRow("hybrid_rerank").p, 3)}).`,
  `The hardest questions are paraphrases whose evidence sits in list- or table-like regions.`,
]));

// ---------------------------------------------------------------- IX
add(section("Discussion"));
add(sub("Answers to the research questions"));
add(Pplain(`**RQ1 (chunking).** Parent–child chunking is best because it decouples the unit that is matched from the unit that is read. Semantic chunking produces chunks so varied in length that similarity scores across them are poorly comparable.`));
add(Pplain(`**RQ2 (embeddings).** The embedding model is the smallest of the three factors on this corpus. Truncation to 256 dimensions is close to free, so the storage–quality trade-off favours small or truncated vectors.`));
add(Pplain(`**RQ3 (retrieval mode).** Hybrid retrieval beats either retriever alone because dense and lexical retrieval fail on different kinds of question; the benefit depends on the corpus containing both kinds of language.`));
add(Pplain(`**RQ4 (re-ranking).** Re-ranking gives the best quality at a large latency cost, mostly by reordering candidates that fusion already found.`));
add(sub("Comparison with prior work"));
add(P(`Broad benchmarks such as MTEB rank embedding models by averages over many corpora [6]. On one specialised genre the ordering compresses: the best and worst of five encoders differ by ${n(SPREAD_EMB)} nDCG@5, a smaller gap than the choice of retrieval mode. Matryoshka representation learning is usually presented as a property of models trained for it [7]; here a model without that training lost little at 256 dimensions. RRF was proposed as a robust way to combine rankings [8]; our question-type breakdown shows when it pays off — when exact identifiers and paraphrases coexist — rather than only that it does.`));
add(sub("Practical implication"));
add(P(`For a team building retrieval over a new document collection, the cheapest high-value step is to label fifty questions by type before choosing any model. If identifiers are common, a lexical retriever is not optional and the embedding model matters little; if the questions are mostly paraphrases, the reverse holds. Tagging questions and labelling them with evidence spans rather than chunk identifiers also makes it possible to compare chunking strategies at all.`));

// ---------------------------------------------------------------- X
add(section("Limitations and Future Work"));
add(sub("Limitations"));
add(bullets([
  `**Small gold set.** ${S.goldset.n} questions separate the main factors when averaged over the grid, but at a single configuration differences of a few questions are not significant (Table XIV). Differences of a few hundredths of nDCG@5 should not be over-read.`,
  "**Question provenance.** The questions were drafted with the assistance of a language model and checked against the text, not written independently by human annotators. Drafted questions may share phrasing habits with the encoders under test; an independent, human-written set would be a stronger test.",
  "**Two documents.** One jurisdiction and one product category. The decision matrix is evidence for this genre, not a general law.",
  "**Binary relevance.** Every evidence-bearing unit counts equally, which understates the advantage of strategies that return tightly scoped context.",
  "**Retrieval only.** Whether a generator then uses the retrieved clause correctly is not measured.",
  "**Untuned parameters.** Chunk sizes, overlaps, the semantic breakpoint percentile, the RRF constant (k = 60) and the candidate pool (30) were set once and not tuned.",
  "**Shared codes.** Exclusion codes recur across insurers with different meanings; the benchmark does not filter by policy.",
]));
add(sub("Future work"));
add(P(`The next steps are to grow the gold set to around 150 questions written independently by two annotators, so that differences at a single configuration can be tested with useful power; to extend the corpus across more insurers and product types; to implement late chunking and RAPTOR and measure whether their pre-computation repays itself on a larger corpus; to add a generation stage with faithfulness scoring; and to handle the summary tables that defeat every chunker, either with table-aware extraction or by indexing them separately.`));

// ---------------------------------------------------------------- XI
add(section("Conclusion"));
add(P(`We benchmarked four chunking strategies, five embedding configurations and four retrieval modes — ${S.n_configs} configurations — over two health-insurance policy wordings, scoring each against ${S.goldset.n} questions labelled with verbatim evidence spans. Parent–child chunking with hybrid retrieval and re-ranking performed best, and retrieval architecture mattered more than the choice of embedding model. Narrowing the corpus, as our Review 1 feedback asked, is what made the comparison informative: on documents that mix prose with literal identifiers, dense and lexical retrieval fail on different questions, and only a corpus containing both kinds of language can show it. Labelling answers with evidence spans rather than chunk identifiers is the methodological step that made chunking strategies comparable at all, and it costs nothing to adopt.`));

// ---------------------------------------------------------------- team contributions
add(unnumbered("Team Contributions", "TEAM"));
add(table(["Member", "Contribution"], [
  ["Ralph Ethan D’Souza (P1)", "Problem framing and the narrowing of scope after Review 1; corpus selection and preparation."],
  ["Rishaan Deen (P2)", "System architecture; retrieval and fusion; evaluation design, metrics and experimental controls."],
  ["Kushal Raju (P3)", "Benchmark results and analysis: chunking strategies, embedding models and Matryoshka truncation, dense versus lexical retrieval."],
  ["Sanshray Sathyan (P4)", "Decision matrix and cost analysis; Streamlit demo; limitations and future work."],
], [0.28, 0.72]));

// ---------------------------------------------------------------- references
add(unnumbered("References", "REF"));
const REFS = [
  ["P. Lewis et al., “Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks,” NeurIPS, 2020.", "https://arxiv.org/abs/2005.11401"],
  ["P. Sarthi et al., “RAPTOR: Recursive Abstractive Processing for Tree-Organized Retrieval,” ICLR, 2024.", "https://arxiv.org/abs/2401.18059"],
  ["M. Günther et al., “Late Chunking: Contextual Chunk Embeddings Using Long-Context Embedding Models,” arXiv, 2024.", "https://arxiv.org/abs/2409.04701"],
  ["S. Es et al., “RAGAs: Automated Evaluation of Retrieval Augmented Generation,” EACL System Demonstrations, 2024.", "https://arxiv.org/abs/2309.15217"],
  ["N. Thakur et al., “BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models,” NeurIPS Datasets and Benchmarks, 2021.", "https://arxiv.org/abs/2104.08663"],
  ["N. Muennighoff et al., “MTEB: Massive Text Embedding Benchmark,” EACL, 2023.", "https://arxiv.org/abs/2210.07316"],
  ["A. Kusupati et al., “Matryoshka Representation Learning,” NeurIPS, 2022.", "https://arxiv.org/abs/2205.13147"],
  ["G. V. Cormack, C. L. A. Clarke and S. Büttcher, “Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods,” SIGIR, 2009.", null],
  ["S. Robertson and H. Zaragoza, “The Probabilistic Relevance Framework: BM25 and Beyond,” Foundations and Trends in Information Retrieval, vol. 3, no. 4, 2009.", null],
  ["N. Reimers and I. Gurevych, “Sentence-BERT: Sentence Embeddings Using Siamese BERT-Networks,” EMNLP-IJCNLP, 2019.", "https://arxiv.org/abs/1908.10084"],
  ["S. Xiao et al., “C-Pack: Packed Resources for General Chinese Embeddings,” SIGIR, 2024.", "https://arxiv.org/abs/2309.07597"],
  ["L. Merrick et al., “Arctic-Embed: Scalable, Efficient, and Accurate Text Embedding Models,” arXiv, 2024.", "https://arxiv.org/abs/2405.05374"],
  ["R. Nogueira and K. Cho, “Passage Re-ranking with BERT,” arXiv, 2019.", "https://arxiv.org/abs/1901.04085"],
  ["T. Formal, B. Piwowarski and S. Clinchant, “SPLADE: Sparse Lexical and Expansion Model for First Stage Ranking,” SIGIR, 2021.", "https://arxiv.org/abs/2107.05720"],
  ["J. Johnson, M. Douze and H. Jégou, “Billion-Scale Similarity Search with GPUs,” IEEE Transactions on Big Data, 2021.", "https://arxiv.org/abs/1702.08734"],
  ["W. Wang et al., “MiniLM: Deep Self-Attention Distillation for Task-Agnostic Compression of Pre-Trained Transformers,” NeurIPS, 2020.", "https://arxiv.org/abs/2002.10957"],
  ["N. F. Liu et al., “Lost in the Middle: How Language Models Use Long Contexts,” TACL, 2024.", "https://arxiv.org/abs/2307.03172"],
  ["O. Khattab and M. Zaharia, “ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT,” SIGIR, 2020.", "https://arxiv.org/abs/2004.12832"],
];
REFS.forEach(([t, url], i) => add(new Paragraph({
  tabStops: [{ type: TabStopType.LEFT, position: 520 }],
  indent: { left: 520, hanging: 520 }, spacing: { after: 90 }, alignment: AlignmentType.LEFT,
  children: [new TextRun({ text: `[${i + 1}]\t${t}${url ? " Available: " : ""}`, font: SERIF, size: SMALL }),
    ...(url ? [new ExternalHyperlink({ link: url, children: [new TextRun({ text: url, font: SERIF, size: SMALL, color: "1155CC" })] })] : [])],
})));

// ---------------------------------------------------------------- appendices
add(pageBreak());
add(unnumbered("Appendix A: The Gold Set", "APPA"));
add(Pplain(`The ${S.goldset.n} benchmark questions with their type and source document. Evidence spans are published with the repository (data/goldset.json).`));
add(table(["ID", "Doc", "Type", "Question"],
  GOLD.map((g) => [g.qid, g.doc.startsWith("hdfc") ? "HDFC" : "Star", g.type, g.question]),
  [0.07, 0.08, 0.13, 0.72], { size: 17, split: true }));
add(unnumbered("Appendix B: Reproducing the Results", "APPB"));
add(codeBlock([
  `git clone ${REPO}.git`,
  "cd rag-chunking-embeddings-insurance",
  "python -m venv .venv && .venv\\Scripts\\activate",
  "pip install torch --index-url https://download.pytorch.org/whl/cpu",
  "pip install -r requirements.txt",
  "",
  "python src/ingest.py        # PDFs -> cleaned text in corpus/text/",
  "python src/benchmark.py     # verifies the gold set, runs 64 configs x 50 questions",
  "                            # (add --no-rerank to skip the slow cross-encoder arm)",
  "python src/summarise.py     # results/summary.json",
  "python src/figures.py       # figures/",
  "",
  "streamlit run app.py        # the interactive demo",
]));

// ===================================================================== contents
function tocParagraphs() {
  const pageOf = (k) => (TOC[k] !== undefined ? String(TOC[k]) : "0");
  return TOC_ENTRIES.map((e) => new Paragraph({
    tabStops: [{ type: TabStopType.LEFT, position: e.level === 0 ? 900 : 1300 },
               { type: TabStopType.RIGHT, position: TEXT_W, leader: LeaderType ? LeaderType.DOT : "dot" }],
    indent: { left: e.level === 0 ? 0 : 400 },
    spacing: { before: e.level === 0 ? 160 : 30, after: 30 },
    keepNext: e.level === 0,
    children: [new TextRun({ text: `${e.label}\t${e.title}\t${pageOf(e.key)}`, font: SERIF, size: SMALL + 1, bold: e.level === 0 })],
  }));
}
const contents = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: "CONTENTS", font: SERIF, size: 24 })] }),
  ...tocParagraphs(),
];

// ===================================================================== document
const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
  children: [new TextRun({ children: [PageNumber.CURRENT], font: SERIF, size: SMALL })] })] });
const PAGE = { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1300, left: 1440, right: 1440 } };

const doc = new Document({
  creator: "Team 10",
  title: "Clause-Level Retrieval over Health-Insurance Policy Wordings",
  styles: { default: { document: { run: { font: SERIF, size: BODY } } } },
  numbering: { config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 500, hanging: 260 } } } }] },
    { reference: "numbers", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 500, hanging: 320 } } } }] },
  ] },
  sections: [
    { properties: { page: PAGE }, children: cover },
    { properties: { page: { ...PAGE, pageNumbers: { start: 2 } } }, footers: { default: footer },
      children: [...abstract, pageBreak(), ...contents, pageBreak(), ...body] },
  ],
});

// write the heading list for the page-number measurement step
fs.writeFileSync(path.join(ROOT, "report", "_full_toc_entries.json"), JSON.stringify(TOC_ENTRIES, null, 1));
Packer.toBuffer(doc).then((buf) => {
  const out = path.join(ROOT, "report", "Team10_Report.docx");
  fs.writeFileSync(out, buf);
  console.log(`wrote ${out}  (${(buf.length / 1024).toFixed(0)} KB)  tables=${tableNo} figures=${figNo} toc-entries=${TOC_ENTRIES.length}`);
});
