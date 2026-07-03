/**
 * app.js — CFG Explorer UI logic (Enhanced)
 * Features: Ambiguity detection, multiple parse trees, click-by-click derivation,
 *           animated parse tree nodes, arrowed edges, sidebar navigation.
 */

const engine = new CFGEngine();
const ARROW = engine.ARROW;
const EPSILON = engine.EPSILON;
const STEP_ARROW_LEFT = String.fromCodePoint(0x21D2);
const STEP_ARROW_RIGHT = String.fromCodePoint(0x21D0);
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let zoomLevel = 1;
let animationSpeed = 450;
let isPaused = false;
let currentTimeouts = [];
let currentTreeTimeouts = [];

// Step-by-step state per derivation panel
const derivPanelState = {}; // panelId -> { steps, currentStep }
let activeTreeIndex = 0;
let allTreeRoots = [];

/* ── Examples ── */
const EXAMPLES = {
  simple:     { grammar: `S ${ARROW} a S b | ${EPSILON}`, start: 'S', input: 'aabb' },
  palindrome: { grammar: `S ${ARROW} a S a | b S b | a | b | ${EPSILON}`, start: 'S', input: 'abba' },
  arithmetic: { grammar: `E ${ARROW} E + T | T\nT ${ARROW} T * F | F\nF ${ARROW} ( E ) | id`, start: 'E', input: 'id+id*id' },
  balanced:   { grammar: `S ${ARROW} { S } S | ${EPSILON}`, start: 'S', input: '{{}}' },
  ambiguous:  { grammar: `S ${ARROW} S + S | S * S | a | b | c`, start: 'S', input: 'a+b*c' },
  multitree:  {
    grammar: `S ${ARROW} S S | a S b | a b`,
    start: 'S',
    input: 'ababab',
    description: 'Classic ambiguous grammar - "ababab" has 2 distinct parse trees.',
  },
};

/* ── Palettes ── */
const G_CARD_PALETTES = [
  { bg:'rgba(15,118,110,0.08)', border:'rgba(15,118,110,0.16)', lhs:'#0f766e', sym:'rgba(15,118,110,0.1)' },
  { bg:'rgba(37,99,235,0.08)',  border:'rgba(37,99,235,0.16)',  lhs:'#2563eb', sym:'rgba(37,99,235,0.1)'  },
  { bg:'rgba(249,115,22,0.08)', border:'rgba(249,115,22,0.16)', lhs:'#f97316', sym:'rgba(249,115,22,0.1)'  },
  { bg:'rgba(21,128,61,0.08)',  border:'rgba(21,128,61,0.16)',  lhs:'#15803d', sym:'rgba(21,128,61,0.1)'  },
  { bg:'rgba(190,24,93,0.08)',  border:'rgba(190,24,93,0.16)',  lhs:'#be185d', sym:'rgba(190,24,93,0.1)'  },
  { bg:'rgba(146,64,14,0.08)',  border:'rgba(146,64,14,0.16)',  lhs:'#92400e', sym:'rgba(146,64,14,0.1)'  },
];

const NT_COLOR = { fill:'#e7f0ff', stroke:'#2563eb', text:'#15387d', halo:'rgba(37,99,235,0.22)' };
const TERMINAL_COLOR = { fill:'#e8f7ea', stroke:'#15803d', text:'#16532d', halo:'rgba(21,128,61,0.22)' };
const EPSILON_COLOR = { fill:'#fff1d8', stroke:'#f97316', text:'#9a3412', halo:'rgba(249,115,22,0.22)' };

function motionReduced() {
  return reducedMotionQuery.matches;
}

/* ── DOM ── */
const $ = id => document.getElementById(id);
const grammarInput  = $('grammarInput');
const startSym      = $('startSymbol');
const inputStr      = $('inputString');
const btnDerive     = $('btnDerive');
const errorBox      = $('errorBox');
const resultsWrap   = $('resultsWrap');
const derivWrap     = $('derivWrap');
const grammarGrid   = $('grammarGrid');
const symbolLegend  = $('symbolLegend');
const treeContainer = $('treeContainer');
const sidebar = $('sidebar');
const sidebarToggle = $('sidebarToggle');
const sidebarBackdrop = $('sidebarBackdrop');

/* ── Sidebar toggle ── */
function isMobileViewport() {
  return window.matchMedia('(max-width: 768px)').matches;
}

function syncSidebarState() {
  const mobile = isMobileViewport();
  const isOpen = mobile ? sidebar.classList.contains('open') : !sidebar.classList.contains('collapsed');
  sidebarToggle.setAttribute('aria-expanded', String(isOpen));

  if (mobile) {
    sidebar.classList.remove('collapsed');
    document.body.classList.toggle('nav-open', isOpen);
    sidebarBackdrop.hidden = !isOpen;
    return;
  }

  sidebar.classList.remove('open');
  sidebarBackdrop.hidden = true;
  document.body.classList.remove('nav-open');
}

function setSidebarOpen(open) {
  if (isMobileViewport()) {
    sidebar.classList.toggle('open', open);
  } else {
    sidebar.classList.toggle('collapsed', !open);
  }
  syncSidebarState();
}

sidebarToggle.addEventListener('click', () => {
  if (isMobileViewport()) {
    setSidebarOpen(!sidebar.classList.contains('open'));
    return;
  }

  setSidebarOpen(sidebar.classList.contains('collapsed'));
});

sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));
window.addEventListener('resize', syncSidebarState);
syncSidebarState();

document.querySelectorAll('.snav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.snav-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    const target = document.getElementById('sec-' + item.dataset.section);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (isMobileViewport()) setSidebarOpen(false);
  });
});

/* ── Segmented control ── */
let derivType = 'leftmost';
document.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    derivType = btn.dataset.type;
  });
});

/* ── Examples ── */
document.querySelectorAll('.ex-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const ex = EXAMPLES[chip.dataset.example];
    if (!ex) return;
    grammarInput.value = ex.grammar;
    startSym.value     = ex.start;
    inputStr.value     = ex.input;
    chip.animate([{transform:'scale(1)'},{transform:'scale(1.15)'},{transform:'scale(1)'}],{duration:250});

    // Show description hint for multitree example
    const hintEl = document.getElementById('exampleHint');
    if (ex.description && hintEl) {
      hintEl.textContent = `Tip: ${ex.description}`;
      hintEl.classList.remove('hidden');
    } else if (hintEl) {
      hintEl.classList.add('hidden');
    }
  });
});

/* ── Zoom ── */
let currentTreeScroll = null;
$('btnZoomIn').addEventListener('click',  () => applyZoom(zoomLevel + 0.18));
$('btnZoomOut').addEventListener('click', () => applyZoom(zoomLevel - 0.18));
$('btnReset').addEventListener('click',   () => applyZoom(1));
$('btnReplayTree').addEventListener('click', () => { if (allTreeRoots[activeTreeIndex]) replayTree(allTreeRoots[activeTreeIndex]); });

function applyZoom(z) {
  zoomLevel = Math.max(0.25, Math.min(3, z));
  if (currentTreeScroll) currentTreeScroll.style.transform = `scale(${zoomLevel})`;
}

/* ── Animation controls ── */
let globalActivePanelId = null;

function revealAllSteps(panelId) {
  const state = derivPanelState[panelId];
  if (!state) return;
  state.currentStep = state.steps.length - 1;
  updateStepVisibility(panelId);
}

function startPanelPlayback(panelId, { restart = false } = {}) {
  const state = derivPanelState[panelId];
  if (!state) return;

  clearAllAnimations();
  isPaused = false;
  if (restart) state.currentStep = -1;

  if (motionReduced()) {
    revealAllSteps(panelId);
    return;
  }

  updateStepVisibility(panelId);

  const startIndex = state.currentStep + 1;
  for (let i = startIndex; i < state.steps.length; i++) {
    const timeout = setTimeout(() => {
      if (isPaused || globalActivePanelId !== panelId || !derivPanelState[panelId]) return;
      derivPanelState[panelId].currentStep = i;
      updateStepVisibility(panelId);
    }, animationSpeed * (i - startIndex + 1));
    currentTimeouts.push(timeout);
  }
}

function setActivePanel(panelId, { autoplay = false, restart = false } = {}) {
  globalActivePanelId = panelId;
  document.querySelectorAll('.deriv-card').forEach((card) => {
    card.classList.toggle('active-panel', card.id === panelId);
  });

  if (autoplay) {
    startPanelPlayback(panelId, { restart });
  } else {
    updateStepCounter(panelId);
  }
}

$('playBtn').onclick = () => {
  if (globalActivePanelId) startPanelPlayback(globalActivePanelId);
};
$('pauseBtn').onclick = () => {
  isPaused = true;
  clearAllAnimations();
};
$('replayBtn').onclick = () => {
  if (globalActivePanelId) startPanelPlayback(globalActivePanelId, { restart: true });
};
$('speedControl').onchange = e => { animationSpeed = parseInt(e.target.value); };

/* ── Global step controls ── */
$('prevStepBtn').addEventListener('click', () => {
  if (!globalActivePanelId) return;
  const state = derivPanelState[globalActivePanelId];
  if (!state) return;
  isPaused = true;
  clearAllAnimations();
  if (state.currentStep > -1) { state.currentStep--; updateStepVisibility(globalActivePanelId); }
});
$('nextStepBtn').addEventListener('click', () => {
  if (!globalActivePanelId) return;
  const state = derivPanelState[globalActivePanelId];
  if (!state) return;
  isPaused = true;
  clearAllAnimations();
  if (state.currentStep < state.steps.length - 1) { state.currentStep++; updateStepVisibility(globalActivePanelId); }
});

function updateStepCounter(panelId) {
  const state = derivPanelState[panelId];
  if (!state) return;
  const el = $('stepCounter');
  if (el) el.textContent = `${Math.max(0, state.currentStep + 1)} / ${state.steps.length}`;
}

/* ── Main derivation runner ── */
btnDerive.addEventListener('click', runDerivation);
document.addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'Enter') runDerivation(); });

function runDerivation() {
  clearError();
  setLoading(true);
  // Use requestAnimationFrame so the loading state renders before heavy work
  requestAnimationFrame(() => {
    try { _run(); } catch(e) { showError(e.message); } finally { setLoading(false); }
  });
}

// Cached results shared between derivation and ambiguity/tree rendering
let _cachedDerivations = null;
let _cachedInput = null;
let _cachedSearchMeta = null;

function _run() {
  const grammar = grammarInput.value.trim();
  const start   = startSym.value.trim();
  const input   = inputStr.value.trim();

  if (!grammar) throw new Error('Please enter at least one production rule.');
  if (!start)   throw new Error('Please specify a start symbol.');

  engine.parseGrammar(grammar, start);
  renderGrammarSummary();
  clearAllAnimations();
  panelCounter = 0;
  globalActivePanelId = null;

  // Pre-compute leftmost derivations once and reuse them across the UI.
  _cachedInput = input;
  _cachedDerivations = engine.findAllDerivations(input, 'leftmost', 3);
  _cachedSearchMeta = { ...engine.lastSearchMeta };

  renderAmbiguityCheck(input);

  // Derivations
  derivWrap.innerHTML = '';
  Object.keys(derivPanelState).forEach(k => delete derivPanelState[k]);

  const types = derivType === 'both' ? ['leftmost','rightmost'] : [derivType];
  for (const t of types) {
    // Reuse cached leftmost derivation if available to avoid re-running search
    const result = (t === 'leftmost' && _cachedDerivations.length)
      ? _cachedDerivations[0]
      : engine.derive(input, t);
    renderDerivPanel(t, result, input);
  }

  // Parse trees
  renderAllTrees(input);

  // Update sidebar stats
  $('statNT').textContent    = engine.nonTerminals.size;
  $('statT').textContent     = engine.terminals.size;
  if (globalActivePanelId) {
    setActivePanel(globalActivePanelId, { autoplay: true, restart: true });
  }

  resultsWrap.classList.remove('hidden');
  resultsWrap.querySelectorAll('.card').forEach((el,i) => { el.style.animationDelay = `${i*0.07}s`; });
  setTimeout(() => resultsWrap.scrollIntoView({ behavior:'smooth', block:'start' }), 120);
}

/* ── Grammar Summary ── */
function renderGrammarSummary() {
  grammarGrid.innerHTML = '';
  symbolLegend.innerHTML = '';
  let pi = 0;
  for (const [lhs, alts] of Object.entries(engine.productions)) {
    const pal = G_CARD_PALETTES[pi % G_CARD_PALETTES.length]; pi++;
    const card = document.createElement('div');
    card.className = 'g-card';
    card.style.cssText = `background:${pal.bg};border-color:${pal.border};animation-delay:${pi*0.06}s`;
    let html = `<div class="g-lhs" style="color:${pal.lhs}">${lhs}</div><div class="g-rhs">`;
    alts.forEach((alt, i) => {
      if (i > 0) html += `<span class="g-sep">|</span>`;
      alt.forEach(sym => { html += `<span class="g-sym" style="background:${pal.sym};color:${pal.lhs}">${sym}</span>`; });
    });
    html += `</div>`;
    card.innerHTML = html;
    grammarGrid.appendChild(card);
  }
  symbolLegend.innerHTML = `
    <span class="sleg"><span class="sleg-dot" style="background:#2563eb"></span>Non-terminals: ${[...engine.nonTerminals].join(', ')}</span>
    <span class="sleg"><span class="sleg-dot" style="background:#15803d"></span>Terminals: ${[...engine.terminals].join(', ') || '(none)'}</span>
  `;
}

/* ── Ambiguity Check ── */
function renderAmbiguityCheck(input) {
  const el = $('ambiguityResult');

  // Use cached derivations from _run (already computed) — no re-search needed
  const derivations = _cachedDerivations || engine.findAllDerivations(input, 'leftmost', 2);
  const meta = _cachedSearchMeta || engine.lastSearchMeta || {};
  const isAmbiguous = derivations.length >= 2;
  const badge = $('ambBadge');

  let statusLabel = 'Unambiguous';
  let statusColor = 'var(--p-mint-d)';
  if (isAmbiguous) {
    statusLabel = 'Ambiguous';
    statusColor = 'var(--p-peach-d)';
  } else if (meta.truncated) {
    statusLabel = 'Inconclusive';
    statusColor = 'var(--p-sky-d)';
  } else if (!derivations.length) {
    statusLabel = 'No match';
    statusColor = 'var(--p-coral-d)';
  }

  $('statAmb').textContent = statusLabel;
  $('statAmb').style.color = statusColor;

  if (isAmbiguous) {
    badge.textContent = '2+';
    badge.style.display = 'inline-flex';
  } else {
    badge.style.display = 'none';
  }

  if (!derivations.length) {
    const limitedCopy = meta.truncated
      ? 'No leftmost derivation was found before the search cap, so ambiguity is still unknown.'
      : 'This string is not derivable from the current grammar.';
    el.innerHTML = `
      <div class="amb-banner amb-fail">
        <span class="amb-icon">!</span>
        <div>
          <div class="amb-title">No derivation found</div>
          <div class="amb-sub">${limitedCopy}</div>
        </div>
      </div>`;
    return;
  }

  if (!isAmbiguous && !meta.truncated) {
    el.innerHTML = `
      <div class="amb-banner amb-ok">
        <span class="amb-icon">OK</span>
        <div>
          <div class="amb-title">Grammar appears unambiguous for this input</div>
          <div class="amb-sub">One leftmost derivation was found for <code>"${input || EPSILON}"</code>. This is an input-specific check, not a proof for every possible string.</div>
        </div>
      </div>`;
  } else if (!isAmbiguous && meta.truncated) {
    el.innerHTML = `
      <div class="amb-banner amb-warn">
        <span class="amb-icon">~</span>
        <div>
          <div class="amb-title">Ambiguity check was capped for speed</div>
          <div class="amb-sub">A valid derivation was found for <code>"${input || EPSILON}"</code>, but no alternative derivation was found before the search limit. Treat this result as inconclusive.</div>
        </div>
      </div>`;
  } else {
    let html = `
      <div class="amb-banner amb-warn">
        <span class="amb-icon">2+</span>
        <div>
          <div class="amb-title">Grammar is AMBIGUOUS for this input!</div>
          <div class="amb-sub">Found ${derivations.length} distinct leftmost derivations for <code>"${input || EPSILON}"</code>. That means this string has multiple parse trees.</div>
        </div>
      </div>
      <div class="amb-derivs">`;

    derivations.forEach((deriv, di) => {
      html += `
        <div class="amb-deriv-card" style="animation-delay:${di*0.1}s">
          <div class="amb-deriv-title">Derivation ${di + 1}</div>
          <div class="amb-steps-mini">`;
      deriv.steps.forEach((step, si) => {
        const str = step.map(s => s === EPSILON ? EPSILON : s).join(' ');
        html += `<div class="amb-step-mini">
          <span class="amb-step-num">${si}</span>
          <span class="amb-step-str">${str}</span>
          ${si < deriv.rules.length ? `<span class="amb-step-rule">${deriv.rules[si]}</span>` : ''}
        </div>`;
      });
      html += `</div></div>`;
    });

    html += `</div>`;
    el.innerHTML = html;
  }

  if (meta.truncated && derivations.length >= 2) {
    el.insertAdjacentHTML('beforeend', `<div class="amb-note">The search stopped early to keep the page responsive. Showing the first ${derivations.length} derivations that were found.</div>`);
  }
}

/* ── Derivation Panel (click-by-click) ── */
let panelCounter = 0;
function renderDerivPanel(type, result, input) {
  const panelId = 'panel-' + (panelCounter++);
  const isLM  = type === 'leftmost';
  const cls   = isLM ? 'lm' : 'rm';
  const icon  = isLM ? 'LM' : 'RM';
  const title = isLM ? 'Leftmost Derivation' : 'Rightmost Derivation';
  const steps = result.steps || [];
  const rules = result.rules || [];
  const stepCount = Math.max(steps.length - 1, 0);

  // Register state
  derivPanelState[panelId] = { steps, currentStep: -1 };
  if (!globalActivePanelId) globalActivePanelId = panelId;

  const card = document.createElement('div');
  card.className = 'deriv-card';
  card.id = panelId;
  card.style.animationDelay = isLM ? '0.1s' : '0.2s';

  card.addEventListener('click', () => {
    setActivePanel(panelId);
  });

  // Header
  const hdr = document.createElement('div');
  hdr.className = `deriv-hdr ${cls}`;
  hdr.innerHTML = `
    <div class="deriv-hdr-icon">${icon}</div>
    <div class="deriv-hdr-title">${title}</div>
    <span class="deriv-hdr-count">${stepCount} step${stepCount === 1 ? '' : 's'}</span>
    <div class="deriv-step-controls">
      <button class="step-nav-btn" data-panel="${panelId}" data-dir="prev" title="Previous step">Prev</button>
      <button class="step-nav-btn step-nav-next" data-panel="${panelId}" data-dir="next" title="Next step">Next</button>
      <button class="step-nav-btn" data-panel="${panelId}" data-dir="all" title="Show all">Show all</button>
    </div>
    <span class="deriv-chevron open">v</span>
  `;
  card.appendChild(hdr);

  // Body
  const body = document.createElement('div');
  body.className = 'deriv-body open';
  const bodyInner = document.createElement('div');
  bodyInner.className = 'deriv-body-inner';

  // Steps list
  const list = document.createElement('div');
  list.className = 'steps-list';
  list.id = panelId + '-list';

  steps.forEach((sent, idx) => {
    const row = document.createElement('div');
    row.className = `step-row ${cls}`;
    row.dataset.stepIdx = idx;

    const numBadge = document.createElement('div');
    numBadge.className = 'step-num-badge';
    numBadge.textContent = idx;
    row.appendChild(numBadge);

    const content = document.createElement('div');
    content.className = 'step-content';

    const rule = rules[idx - 1] || '';
    const appliedNT = rule ? rule.split(ARROW)[0].trim() : null;
    let ntMarked = false;

    const sentDiv = document.createElement('div');
    sentDiv.className = 'step-sentential';

    const tokens = (sent.length ? sent : [EPSILON]);
    tokens.forEach(sym => {
      const span = document.createElement('span');
      if (sym === EPSILON) {
        span.className = 'chip-eps'; span.textContent = EPSILON;
      } else if (engine.isNonTerminal(sym)) {
        span.className = 'chip-nt';
        if (appliedNT && sym === appliedNT && !ntMarked && idx > 0) {
          span.classList.add('active-expand'); ntMarked = true;
        }
        span.textContent = sym;
      } else {
        span.className = 'chip-term'; span.textContent = sym;
      }
      sentDiv.appendChild(span);
    });
    content.appendChild(sentDiv);

    if (rule) {
      const ruleDiv = document.createElement('div');
      ruleDiv.className = 'step-rule';
      ruleDiv.textContent = rule;
      content.appendChild(ruleDiv);
    }
    row.appendChild(content);

    const arrowCol = document.createElement('div');
    arrowCol.className = 'step-arrow-col';
    if (idx < steps.length - 1) arrowCol.textContent = isLM ? STEP_ARROW_LEFT : STEP_ARROW_RIGHT;
    row.appendChild(arrowCol);

    list.appendChild(row);
  });

  bodyInner.appendChild(list);

  // Final banner
  const banner = document.createElement('div');
  banner.className = `final-banner ${result.success ? 'ok' : 'err'}`;
  banner.style.display = 'none';
  banner.innerHTML = result.success
    ? `Derived <strong>"${input || EPSILON}"</strong> in ${stepCount} step${stepCount === 1 ? '' : 's'}.`
    : `Could not derive <strong>"${input || EPSILON}"</strong>. Check the rules or the input string.`;
  bodyInner.appendChild(banner);

  body.appendChild(bodyInner);
  card.appendChild(body);
  derivWrap.appendChild(card);

  // Step navigation buttons
  hdr.querySelectorAll('.step-nav-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      isPaused = true;
      clearAllAnimations();
      setActivePanel(panelId);
      const state = derivPanelState[panelId];
      const dir = btn.dataset.dir;
      if (dir === 'prev' && state.currentStep > -1) state.currentStep--;
      else if (dir === 'next' && state.currentStep < state.steps.length - 1) state.currentStep++;
      else if (dir === 'all') revealAllSteps(panelId);
      updateStepVisibility(panelId);
      updateStepCounter(panelId);
    });
  });

  // Collapse toggle
  hdr.addEventListener('click', e => {
    if (e.target.closest('.step-nav-btn')) return;
    const chevron = hdr.querySelector('.deriv-chevron');
    body.classList.toggle('open');
    chevron.classList.toggle('open');
  });

  if (panelId !== globalActivePanelId) {
    revealAllSteps(panelId);
  }
}

function updateStepVisibility(panelId) {
  const state = derivPanelState[panelId];
  if (!state) return;
  const list = document.getElementById(panelId + '-list');
  if (!list) return;
  const rows = list.querySelectorAll('.step-row');
  rows.forEach((row, i) => {
    if (i <= state.currentStep) row.classList.add('vis');
    else row.classList.remove('vis');
  });

  // Update banner
  const card = document.getElementById(panelId);
  if (card) {
    const banner = card.querySelector('.final-banner');
    if (banner) banner.style.display = state.currentStep >= state.steps.length - 1 ? 'flex' : 'none';
  }

  updateStepCounter(panelId);
}

/* ── Parse Trees ── */
function renderAllTrees(input) {
  const tabsEl = $('treeTabs');
  treeContainer.innerHTML = '';
  tabsEl.innerHTML = '';
  allTreeRoots = [];
  activeTreeIndex = 0;
  currentTreeScroll = null;

  // Reuse cached derivations (already computed in _run) — no extra search
  const allDerivs = _cachedDerivations || [];
  let roots = [];

  try {
    if (allDerivs.length > 0) {
      roots = buildTreesFromDerivations(allDerivs);
    } else {
      const singleRoot = engine.buildParseTree(input);
      if (singleRoot) roots = [singleRoot];
    }
  } catch(e) {
    roots = [];
  }

  allTreeRoots = roots;
  $('statSteps').textContent = roots.length ? String(roots.length) : '—';

  if (!roots.length) {
    const message = _cachedSearchMeta?.truncated
      ? 'Parse tree generation was skipped because the derivation search hit its safety cap.'
      : `Could not build a parse tree for "${input || EPSILON}".`;
    treeContainer.innerHTML = `<div class="tree-error">${message}</div>`;
    return;
  }

  // Create tabs if multiple trees
  if (roots.length > 1) {
    roots.forEach((_, i) => {
      const tab = document.createElement('button');
      tab.className = 'tree-tab' + (i === 0 ? ' active' : '');
      tab.textContent = `Parse Tree ${i + 1}`;
      if (i === 0) tab.title = 'Primary derivation';
      else tab.title = 'Alternative derivation (ambiguity)';
      tab.addEventListener('click', () => {
        tabsEl.querySelectorAll('.tree-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        activeTreeIndex = i;
        showTree(i);
      });
      tabsEl.appendChild(tab);
    });
    // Ambiguity indicator
    const ambTag = document.createElement('span');
    ambTag.className = 'tree-amb-tag';
    ambTag.textContent = 'Multiple parse trees detected';
    tabsEl.appendChild(ambTag);
  }

  showTree(0);
}

function buildTreesFromDerivations(derivations) {
  return derivations
    .map((derivation) => engine.buildTreeFromDerivation(derivation))
    .filter(Boolean);
}

function showTree(index) {
  activeTreeIndex = index;
  treeContainer.innerHTML = '';
  applyZoom(1);
  clearTreeAnimations();

  const root = allTreeRoots[index];
  if (!root) {
    treeContainer.innerHTML = `<div class="tree-error">No parse tree available.</div>`;
    return;
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'tree-vp';

  const scrollInner = document.createElement('div');
  scrollInner.className = 'tree-scroll-inner';
  currentTreeScroll = scrollInner;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'treeSvg';
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  scrollInner.appendChild(svg);
  wrapper.appendChild(scrollInner);
  treeContainer.appendChild(wrapper);

  drawTree(svg, root);
}

function replayTree(root) {
  if (!currentTreeScroll) return;
  const svg = currentTreeScroll.querySelector('svg');
  if (!svg || !root) return;
  clearTreeAnimations();
  svg.innerHTML = '';
  drawTree(svg, root);
}

/* ── Tree Drawing (with arrows + node-by-node animation) ── */
function drawTree(svg, root) {
  const reduced = motionReduced();
  const R = 24;
  const HG = 78;
  const VG = 96;
  const EDGE_DURATION = reduced ? 1 : 420;
  const NODE_DURATION = reduced ? 1 : 520;

  function calcWidth(node, depth = 0) {
    node._depth = depth;
    if (!node.children || !node.children.length) {
      node._w = HG;
      return;
    }
    node.children.forEach((child) => calcWidth(child, depth + 1));
    node._w = Math.max(node.children.reduce((sum, child) => sum + child._w, 0), HG);
  }

  function assignXY(node, x, y) {
    node._x = x;
    node._y = y;
    if (!node.children || !node.children.length) return;
    let cx = x - node._w / 2;
    for (const child of node.children) {
      assignXY(child, cx + child._w / 2, y + VG);
      cx += child._w;
    }
  }

  function maxDepth(node) {
    return !node.children || !node.children.length
      ? 0
      : 1 + Math.max(...node.children.map(maxDepth));
  }

  calcWidth(root);
  const width = Math.max(root._w + 150, 560);
  const height = (maxDepth(root) + 1) * VG + R * 2 + 84;
  assignXY(root, width / 2, R + 44);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const uid = Math.random().toString(36).slice(2, 7);
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.innerHTML = `
    <marker id="arrowhead-${uid}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="rgba(70,92,109,0.52)"/>
    </marker>
    <marker id="arrowhead-term-${uid}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="rgba(21,128,61,0.58)"/>
    </marker>
    <filter id="nodeGlow-${uid}" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;
  svg.appendChild(defs);

  function nodePalette(node) {
    if (node.type === 'terminal') {
      return TERMINAL_COLOR;
    }
    if (node.type === 'epsilon') {
      return EPSILON_COLOR;
    }
    return NT_COLOR;
  }

  const bfsOrder = [];
  const queue = [root];
  while (queue.length) {
    const node = queue.shift();
    node._vizIndex = bfsOrder.length;
    bfsOrder.push(node);
    if (node.children) node.children.forEach((child) => queue.push(child));
  }

  const NODE_STAGGER = reduced ? 0 : Math.max(70, Math.min(150, Math.floor(1200 / Math.max(bfsOrder.length, 1))));
  const edgeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const nodeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.appendChild(edgeLayer);
  svg.appendChild(nodeLayer);

  const edgeMap = new Map();

  function buildEdge(parent, child) {
    const dx = child._x - parent._x;
    const dy = child._y - parent._y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / length;
    const uy = dy / length;
    const sx = parent._x + ux * (R + 4);
    const sy = parent._y + uy * (R + 4);
    const ex = child._x - ux * (R + 8);
    const ey = child._y - uy * (R + 8);
    const curve = Math.max(16, Math.abs(dx) * 0.12);
    const c1x = sx + dx * 0.18;
    const c1y = sy + curve;
    const c2x = ex - dx * 0.18;
    const c2y = ey - curve * 0.35;
    const d = `M${sx},${sy} C${c1x},${c1y} ${c2x},${c2y} ${ex},${ey}`;

    const glow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    glow.setAttribute('d', d);
    glow.setAttribute('class', 't-edge-glow');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 't-edge');
    path.setAttribute('marker-end', child.type === 'terminal' || child.type === 'epsilon'
      ? `url(#arrowhead-term-${uid})`
      : `url(#arrowhead-${uid})`);

    edgeLayer.appendChild(glow);
    edgeLayer.appendChild(path);

    const dashLength = path.getTotalLength();
    [glow, path].forEach((edge) => {
      edge.style.strokeDasharray = `${dashLength}`;
      edge.style.strokeDashoffset = `${dashLength}`;
    });

    return { path, glow, dashLength };
  }

  function collectEdges(node) {
    if (!node.children) return;
    for (const child of node.children) {
      edgeMap.set(child, buildEdge(node, child));
      collectEdges(child);
    }
  }
  collectEdges(root);

  function revealEdge(edgeInfo) {
    if (!edgeInfo) return;
    const edges = [edgeInfo.glow, edgeInfo.path];
    edges.forEach((edge, index) => {
      edge.style.opacity = index === 0 ? '0.68' : '1';
      if (reduced || typeof edge.animate !== 'function') {
        edge.style.transition = `stroke-dashoffset ${EDGE_DURATION}ms cubic-bezier(.22,1,.36,1), opacity 180ms ease`;
        requestAnimationFrame(() => {
          edge.style.strokeDashoffset = '0';
        });
        return;
      }
      edge.animate(
        [
          { opacity: 0, strokeDashoffset: edgeInfo.dashLength },
          { opacity: index === 0 ? 0.68 : 1, strokeDashoffset: 0 },
        ],
        {
          duration: EDGE_DURATION,
          easing: 'cubic-bezier(.22,1,.36,1)',
          fill: 'forwards',
        },
      );
      edge.style.strokeDashoffset = '0';
    });
  }

  function buildNodeGroup(node) {
    const palette = nodePalette(node);
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', 't-node-g');

    const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    halo.setAttribute('cx', node._x);
    halo.setAttribute('cy', node._y);
    halo.setAttribute('r', node._depth === 0 ? R + 11 : R + 8);
    halo.setAttribute('class', 't-halo');
    halo.setAttribute('fill', palette.halo || 'rgba(15,118,110,0.18)');
    group.appendChild(halo);

    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', node._x);
    circle.setAttribute('cy', node._y);
    circle.setAttribute('r', node._depth === 0 ? R + 2 : R);
    circle.setAttribute('class', 't-circle');
    circle.setAttribute('fill', palette.fill);
    circle.setAttribute('stroke', palette.stroke);
    circle.setAttribute('filter', `url(#nodeGlow-${uid})`);
    group.appendChild(circle);

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', node._x);
    label.setAttribute('y', node._y);
    label.setAttribute('class', 't-label');
    label.setAttribute('fill', palette.text);
    label.setAttribute('font-size', node.label.length > 2 ? '10' : '12');
    label.textContent = node.label;
    group.appendChild(label);

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = node.type === 'nonterminal'
      ? `Non-terminal: ${node.label}`
      : node.type === 'epsilon'
        ? `Empty string (${EPSILON})`
        : `Terminal: ${node.label}`;
    group.appendChild(title);

    group.addEventListener('mouseenter', () => {
      const edgeInfo = edgeMap.get(node);
      if (!edgeInfo) return;
      edgeInfo.path.style.stroke = palette.stroke;
      edgeInfo.path.style.strokeWidth = '3.1';
      edgeInfo.glow.style.stroke = palette.stroke;
      edgeInfo.glow.style.opacity = '0.95';
    });
    group.addEventListener('mouseleave', () => {
      const edgeInfo = edgeMap.get(node);
      if (!edgeInfo) return;
      edgeInfo.path.style.stroke = '';
      edgeInfo.path.style.strokeWidth = '';
      edgeInfo.glow.style.stroke = '';
      edgeInfo.glow.style.opacity = '0.68';
    });

    return group;
  }

  bfsOrder.forEach((node, index) => {
    const group = buildNodeGroup(node);
    nodeLayer.appendChild(group);
    const edgeInfo = edgeMap.get(node);
    const delay = NODE_STAGGER * index;
    const timeout = setTimeout(() => {
      revealEdge(edgeInfo);

      const revealNode = () => {
        group.classList.add('is-visible');
        if (reduced || typeof group.animate !== 'function') {
          group.style.opacity = '1';
          group.style.transform = 'translateY(0) scale(1)';
        } else {
          group.animate(
            [
              { opacity: 0, transform: 'translateY(14px) scale(0.7)' },
              { opacity: 1, transform: 'translateY(0) scale(1.06)' },
              { opacity: 1, transform: 'translateY(0) scale(1)' },
            ],
            {
              duration: NODE_DURATION,
              easing: 'cubic-bezier(.16,1,.3,1)',
              fill: 'forwards',
            },
          );
        }
        group.style.opacity = '1';
        group.style.transform = 'translateY(0) scale(1)';
        if (node.type === 'nonterminal') {
          group.classList.add('is-live');
        }
      };

      if (reduced || !edgeInfo) {
        revealNode();
        return;
      }

      const nodeTimeout = setTimeout(revealNode, Math.min(EDGE_DURATION * 0.55, 180));
      currentTreeTimeouts.push(nodeTimeout);
    }, delay);
    currentTreeTimeouts.push(timeout);
  });
}

/* ── Utilities ── */
function showError(msg) {
  errorBox.textContent = `Please check: ${msg}`;
  errorBox.classList.remove('hidden');
}
function clearError() { errorBox.classList.add('hidden'); errorBox.textContent = ''; }

function setLoading(on) {
  if (on) {
    btnDerive.innerHTML = `<span class="cta-bg"></span><span class="spinner"></span><span>Building workspace...</span>`;
    btnDerive.disabled = true;
  } else {
    btnDerive.innerHTML = `<span class="cta-bg"></span><svg class="cta-icon" width="16" height="16" viewBox="0 0 16 16"><polygon points="3,1 15,8 3,15" fill="white"/></svg><span>Derive and visualize</span>`;
    btnDerive.disabled = false;
  }
}

function clearAllAnimations() {
  currentTimeouts.forEach(t => clearTimeout(t));
  currentTimeouts = [];
  clearTreeAnimations();
}

function clearTreeAnimations() {
  currentTreeTimeouts.forEach(t => clearTimeout(t));
  currentTreeTimeouts = [];
}
