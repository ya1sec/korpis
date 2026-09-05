const CORPORA = [
  { id: "macbeth", label: "MACBETH", path: "./data/shakespeare-macbeth.txt" },
  { id: "hamlet", label: "HAMLET", path: "./data/shakespeare-hamlet.txt" },
  { id: "caesar", label: "JULIUS CAESAR", path: "./data/shakespeare-caesar.txt" },
  { id: "finnegan", label: "FINNEGANS WAKE", path: "./data/fw.txt" },
  { id: "whitman", label: "LEAVES OF GRASS", path: "./data/whitman-leaves.txt" },
  { id: "wittgenstein", label: "TRACTATUS", path: "./data/wittgenstein.txt" },
  { id: "dante", label: "PURGATORIO", path: "./data/dante.txt" },
  { id: "wells", label: "FIRST MEN IN THE MOON", path: "./data/wells.txt" },
  { id: "beckett", label: "THREE NOVELS", path: "./data/threenovels.txt" },
  { id: "chesterton", label: "CHESTERTON", path: "./data/chesterton-thursday.txt" },
  { id: "kafka", label: "METAMORPHOSIS", path: "./data/kafka.txt" },
  { id: "blake", label: "BLAKE", path: "./data/blake-poems.txt" },
  { id: "surrealism", label: "SURREALIST MANIFESTO", path: "./data/surrealism.txt" },
  { id: "bonbon", label: "BONBON", path: "./data/bonbon.txt" }
];

const TARGET_LINES = 18;
const MIN_CHUNK_WORDS = 6;
const MAX_CHUNK_WORDS = 18;
const REARRANGE_MIN = 3;
const REARRANGE_MAX = 11;

const poemEl = document.getElementById("poem");
const statusEl = document.getElementById("copyStatus");
const generateBtn = document.getElementById("generateBtn");
const rearrangeBtn = document.getElementById("rearrangeBtn");

let corpusData = [];
let currentFragments = [];
let copyTimeout;

setButtonState(true, true, "Loading …", "Loading …");

loadCorpora()
  .then(() => {
    setButtonState(false, true, "Fill Page", "Rearrange");
  })
  .catch((err) => {
    console.error(err);
    setPlaceholder("FAILED TO LOAD CORPORA. REFRESH TO TRY AGAIN.");
  });

generateBtn.addEventListener("click", () => {
  if (!corpusData.length) return;
  currentFragments = buildFullPage();
  renderPoem();
  setButtonState(false, false, "Fill Page", "Rearrange");
});

rearrangeBtn.addEventListener("click", () => {
  if (!currentFragments.length) return;
  currentFragments = rearrangeFragments(currentFragments);
  renderPoem();
});

poemEl.addEventListener("click", () => {
  if (!currentFragments.length) return;
  copyPoem();
});

function setButtonState(generateDisabled, rearrangeDisabled, genLabel, rearrangeLabel) {
  generateBtn.disabled = generateDisabled;
  rearrangeBtn.disabled = rearrangeDisabled;
  if (genLabel) generateBtn.textContent = genLabel;
  if (rearrangeLabel) rearrangeBtn.textContent = rearrangeLabel;
}

async function loadCorpora() {
  const loaders = CORPORA.map(async (corpus) => {
    const response = await fetch(corpus.path);
    if (!response.ok) {
      throw new Error(`Failed to load ${corpus.path}`);
    }
    const text = (await response.text()).replace(/\r/g, " ");
    const words = text.split(/\s+/).filter(Boolean);
    corpusData.push({ ...corpus, words });
  });
  await Promise.all(loaders);
}

function buildFullPage() {
  const fragments = [];
  corpusData.forEach((corpus) => {
    const fragment = createFragmentFromCorpus(corpus);
    if (fragment.tokens.length) {
      fragments.push(fragment);
    }
  });

  while (fragments.length < TARGET_LINES) {
    const randomCorpus = corpusData[Math.floor(Math.random() * corpusData.length)];
    const fragment = createFragmentFromCorpus(randomCorpus);
    if (fragment.tokens.length) {
      fragments.push(fragment);
    }
  }

  return fragments.slice(0, TARGET_LINES);
}

function createFragmentFromCorpus(corpus) {
  const maxChunk = Math.min(MAX_CHUNK_WORDS, corpus.words.length);
  const minChunk = Math.min(MIN_CHUNK_WORDS, maxChunk || MIN_CHUNK_WORDS);
  const chunkLength = randomInt(minChunk, maxChunk || minChunk);
  const maxStart = Math.max(0, corpus.words.length - chunkLength);
  const startIndex = randomInt(0, maxStart || 0);
  const slice = corpus.words.slice(startIndex, startIndex + chunkLength);
  const tokens = slice.map((word) => ({
    value: tidyWord(word),
    sourceId: corpus.id,
    sourceLabel: corpus.label
  }));
  return { tokens };
}

function rearrangeFragments(fragments) {
  const pool = fragments.flatMap((fragment) =>
    fragment.tokens.map((token) => ({ ...token }))
  );
  shuffle(pool);

  const rearranged = [];
  let index = 0;
  while (index < pool.length && rearranged.length < TARGET_LINES) {
    const chunkLength = randomInt(REARRANGE_MIN, REARRANGE_MAX);
    const chunk = pool.slice(index, index + chunkLength);
    if (chunk.length) {
      rearranged.push({ tokens: chunk });
    }
    index += chunkLength;
  }

  if (!rearranged.length) {
    return fragments;
  }

  return rearranged;
}

function renderPoem() {
  if (!currentFragments.length) {
    setPlaceholder('PRESS "FILL PAGE" TO GENERATE.');
    return;
  }

  const html = currentFragments
    .map((fragment) => {
      const text = fragment.tokens.map((token) => token.value).join(" ");
      const sources = formatSources(fragment.tokens);
      return `
        <div class="poem-line">
          <div class="source-tag">${escapeHtml(sources)}</div>
          <div class="line-text">${escapeHtml(text)}</div>
        </div>
      `;
    })
    .join("\n");

  poemEl.innerHTML = html;
}

async function copyPoem() {
  const text = currentFragments
    .map((fragment) => fragment.tokens.map((token) => token.value).join(" "))
    .join("\n");

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopy(text);
    }
    flashStatus("POEM COPIED");
  } catch (err) {
    console.error(err);
    flashStatus("COPY FAILED");
  }
}

function fallbackCopy(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function flashStatus(message) {
  statusEl.textContent = message;
  statusEl.classList.add("visible");
  clearTimeout(copyTimeout);
  copyTimeout = setTimeout(() => {
    statusEl.classList.remove("visible");
  }, 1500);
}

function formatSources(tokens) {
  const unique = Array.from(new Set(tokens.map((token) => token.sourceLabel)));
  return unique.join(" / ");
}

function tidyWord(word) {
  return word.replace(/\s+/g, " ").trim();
}

function randomInt(min, max) {
  const low = Math.ceil(min);
  const high = Math.floor(max);
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setPlaceholder(text) {
  poemEl.innerHTML = `<div class="placeholder">${escapeHtml(text)}</div>`;
}
