/**
 * cfg.js - Context-Free Grammar engine
 * Parses productions, searches leftmost/rightmost derivations, and builds parse
 * trees from leftmost derivations with safety limits so the UI stays responsive.
 */
class CFGEngine {
  constructor() {
    this.ARROW = String.fromCodePoint(0x2192);
    this.EPSILON = String.fromCodePoint(0x03B5);
    this.MAX_STEPS = 80;
    this.SEARCH_LIMITS = {
      deriveNodes: 30000,
      deriveMs: 1200,
      ambiguityNodes: 70000,
      ambiguityMs: 1600,
      perStateVisits: 6,
    };

    this.lastSearchMeta = this._emptySearchMeta();
    this._resetGrammar();
  }

  _resetGrammar() {
    this.productions = {};
    this.terminals = new Set();
    this.nonTerminals = new Set();
    this.startSymbol = 'S';
    this.minLengths = {};
  }

  _emptySearchMeta() {
    return {
      explored: 0,
      truncated: false,
      timedOut: false,
      hitNodeLimit: false,
      maxResultsReached: false,
    };
  }

  parseGrammar(text, startSymbol) {
    this._resetGrammar();
    this.startSymbol = String(startSymbol || '').trim();

    const normalizedText = this._normalizeGrammarText(text);
    const lines = normalizedText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('//') && !line.startsWith('#'));

    if (!lines.length) {
      throw new Error('Grammar is empty.');
    }

    for (const line of lines) {
      const match = line.match(/^(.*?)\s*(?:->|→|::=|:)\s*(.+)$/);
      if (!match) {
        throw new Error(`Invalid rule (missing ${this.ARROW}): "${line}"`);
      }

      const lhs = match[1].trim();
      const rhs = match[2].trim();
      if (!lhs) {
        throw new Error(`Empty left-hand side in: "${line}"`);
      }

      this.nonTerminals.add(lhs);
      if (!this.productions[lhs]) {
        this.productions[lhs] = [];
      }

      for (const alt of rhs.split('|')) {
        this.productions[lhs].push(this._tokenize(alt.trim()));
      }
    }

    if (!this.productions[this.startSymbol]) {
      throw new Error(`Start symbol "${this.startSymbol}" has no production rules.`);
    }

    for (const alts of Object.values(this.productions)) {
      for (const alt of alts) {
        for (const sym of alt) {
          if (sym !== this.EPSILON && !this.nonTerminals.has(sym)) {
            this.terminals.add(sym);
          }
        }
      }
    }

    this._computeMinLengths();
  }

  derive(inputString, type = 'leftmost') {
    const target = this._normalizeInputString(inputString);
    const { results, meta } = this._searchDerivations(target, {
      leftmost: type !== 'rightmost',
      maxResults: 1,
      maxNodes: this.SEARCH_LIMITS.deriveNodes,
      maxMs: this.SEARCH_LIMITS.deriveMs,
    });

    this.lastSearchMeta = meta;
    if (results.length) {
      return results[0];
    }

    return {
      success: false,
      steps: [[this.startSymbol]],
      rules: [],
      truncated: meta.truncated,
    };
  }

  findAllDerivations(inputString, type = 'leftmost', maxDerivations = 3) {
    const target = this._normalizeInputString(inputString);
    const { results, meta } = this._searchDerivations(target, {
      leftmost: type !== 'rightmost',
      maxResults: maxDerivations,
      maxNodes: this.SEARCH_LIMITS.ambiguityNodes,
      maxMs: this.SEARCH_LIMITS.ambiguityMs,
      allowRevisits: true,
    });

    this.lastSearchMeta = meta;
    return results;
  }

  checkAmbiguity(inputString) {
    const derivations = this.findAllDerivations(inputString, 'leftmost', 2);
    return {
      isAmbiguous: derivations.length >= 2,
      derivations,
      meta: this.lastSearchMeta,
    };
  }

  buildParseTree(inputString) {
    const derivation = this.findAllDerivations(inputString, 'leftmost', 1)[0];
    return derivation ? this.buildTreeFromDerivation(derivation) : null;
  }

  buildAllParseTrees(inputString, maxTrees = 3) {
    return this.findAllDerivations(inputString, 'leftmost', maxTrees)
      .map((derivation) => this.buildTreeFromDerivation(derivation))
      .filter(Boolean);
  }

  buildTreeFromDerivation(derivation) {
    if (!derivation || !Array.isArray(derivation.rules)) {
      return null;
    }

    const root = this._makeNode(this.startSymbol);
    const frontier = [root];

    for (const ruleText of derivation.rules) {
      const parsedRule = this._parseRuleLabel(ruleText);
      if (!parsedRule) {
        return null;
      }

      const { lhs, rhsSymbols } = parsedRule;
      const nodeIndex = frontier.findIndex((node) => node.label === lhs);
      if (nodeIndex === -1) {
        return null;
      }

      const node = frontier[nodeIndex];
      frontier.splice(nodeIndex, 1);
      node.children = rhsSymbols.map((sym) => this._makeNode(sym));

      const childFrontier = node.children.filter((child) => child.type === 'nonterminal');
      frontier.splice(nodeIndex, 0, ...childFrontier);
    }

    return root;
  }

  isNonTerminal(sym) {
    return this.nonTerminals.has(sym);
  }

  isTerminal(sym) {
    return sym !== this.EPSILON && !this.nonTerminals.has(sym);
  }

  _normalizeGrammarText(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[⇒⟶➜➝➞➔]/g, this.ARROW)
      .replace(/[ϵ]/g, this.EPSILON)
      .replace(/\b(?:epsilon|lambda)\b/gi, this.EPSILON);
  }

  _normalizeInputString(inputString) {
    const raw = String(inputString || '')
      .replace(/[ϵ]/g, this.EPSILON)
      .trim();

    if (!raw || /^(?:ε|epsilon|lambda)$/i.test(raw)) {
      return '';
    }

    return raw.replace(/\s+/g, '');
  }

  _tokenize(str) {
    const normalized = this._normalizeGrammarText(str).trim();
    if (!normalized || normalized === this.EPSILON) {
      return [this.EPSILON];
    }

    const tokens = [];
    let i = 0;

    while (i < normalized.length) {
      const ch = normalized[i];

      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }

      if (/[A-Z]/.test(ch)) {
        let j = i + 1;
        while (j < normalized.length && /[A-Z0-9']/.test(normalized[j])) {
          j += 1;
        }
        tokens.push(normalized.slice(i, j));
        i = j;
        continue;
      }

      if (ch === this.EPSILON) {
        tokens.push(this.EPSILON);
        i += 1;
        continue;
      }

      tokens.push(ch);
      i += 1;
    }

    return tokens.length ? tokens : [this.EPSILON];
  }

  _computeMinLengths() {
    const minLengths = {};
    for (const nt of this.nonTerminals) {
      minLengths[nt] = Number.POSITIVE_INFINITY;
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (const [lhs, alts] of Object.entries(this.productions)) {
        for (const alt of alts) {
          let total = 0;
          let valid = true;

          for (const sym of alt) {
            const symMin = this._symbolMinLength(sym, minLengths);
            if (!Number.isFinite(symMin)) {
              valid = false;
              break;
            }
            total += symMin;
          }

          if (valid && total < minLengths[lhs]) {
            minLengths[lhs] = total;
            changed = true;
          }
        }
      }
    }

    this.minLengths = minLengths;
  }

  _symbolMinLength(sym, table = this.minLengths) {
    if (sym === this.EPSILON) {
      return 0;
    }

    if (this.nonTerminals.has(sym)) {
      return table[sym];
    }

    return sym.length;
  }

  _searchDerivations(target, options) {
    const {
      leftmost = true,
      maxResults = 1,
      maxNodes = this.SEARCH_LIMITS.deriveNodes,
      maxMs = this.SEARCH_LIMITS.deriveMs,
      allowRevisits = false,
    } = options || {};

    const initSent = [this.startSymbol];
    const stack = [{ sent: initSent, steps: [] }];
    const resultKeys = new Set();
    const seenCounts = new Map();
    const deadline = Date.now() + maxMs;
    const results = [];
    const visitCap = allowRevisits ? this.SEARCH_LIMITS.perStateVisits : 1;
    let explored = 0;
    let timedOut = false;
    let hitNodeLimit = false;

    while (stack.length && results.length < maxResults) {
      if (Date.now() > deadline) {
        timedOut = true;
        break;
      }
      if (explored >= maxNodes) {
        hitNodeLimit = true;
        break;
      }

      const { sent, steps } = stack.pop();
      explored += 1;

      if (steps.length > this.MAX_STEPS || !this._canStillMatch(sent, target)) {
        continue;
      }

      const stateKey = sent.join('\u0001');
      const seen = seenCounts.get(stateKey) || 0;
      if (seen >= visitCap) {
        continue;
      }
      seenCounts.set(stateKey, seen + 1);

      const allDone = sent.every((sym) => this.isTerminal(sym) || sym === this.EPSILON);
      if (allDone) {
        if (this._sentStr(sent) === target) {
          const derivation = this._finalizeDerivation(steps);
          const derivationKey = derivation.rules.join('\u0001');
          if (!resultKeys.has(derivationKey)) {
            resultKeys.add(derivationKey);
            results.push(derivation);
          }
        }
        continue;
      }

      const ntIdx = this._getNonTerminalIndex(sent, leftmost);
      if (ntIdx === -1) {
        continue;
      }

      const nt = sent[ntIdx];
      const alts = this.productions[nt] || [];
      const nextStates = [];

      for (const alt of alts) {
        const replaced = [
          ...sent.slice(0, ntIdx),
          ...alt,
          ...sent.slice(ntIdx + 1),
        ];
        const cleanSent = this._compactSententialForm(replaced);
        if (!this._canStillMatch(cleanSent, target)) {
          continue;
        }

        nextStates.push({
          sent: cleanSent,
          steps: [
            ...steps,
            {
              result: cleanSent,
              rule: this._formatRule(nt, alt),
            },
          ],
          score: this._scoreState(cleanSent, target),
        });
      }

      nextStates.sort((a, b) => a.score - b.score || a.steps.length - b.steps.length);
      for (let i = nextStates.length - 1; i >= 0; i -= 1) {
        stack.push(nextStates[i]);
      }
    }

    return {
      results,
      meta: {
        explored,
        truncated: timedOut || hitNodeLimit,
        timedOut,
        hitNodeLimit,
        maxResultsReached: results.length >= maxResults,
      },
    };
  }

  _finalizeDerivation(steps) {
    return {
      success: true,
      steps: [[this.startSymbol], ...steps.map((step) => step.result)],
      rules: steps.map((step) => step.rule),
    };
  }

  _sentStr(sent) {
    return sent
      .filter((sym) => sym !== this.EPSILON)
      .join('');
  }

  _terminalProjection(sent) {
    return sent
      .filter((sym) => this.isTerminal(sym))
      .join('');
  }

  _sentMinLength(sent) {
    return sent.reduce((total, sym) => total + (this._symbolMinLength(sym) || 0), 0);
  }

  _fixedPrefix(sent) {
    const prefix = [];
    for (const sym of sent) {
      if (sym === this.EPSILON) {
        continue;
      }
      if (!this.isTerminal(sym)) {
        break;
      }
      prefix.push(sym);
    }
    return prefix.join('');
  }

  _fixedSuffix(sent) {
    const suffix = [];
    for (let i = sent.length - 1; i >= 0; i -= 1) {
      const sym = sent[i];
      if (sym === this.EPSILON) {
        continue;
      }
      if (!this.isTerminal(sym)) {
        break;
      }
      suffix.unshift(sym);
    }
    return suffix.join('');
  }

  _canStillMatch(sent, target) {
    const projected = this._terminalProjection(sent);
    if (projected.length > target.length) {
      return false;
    }

    const minLength = this._sentMinLength(sent);
    if (minLength > target.length) {
      return false;
    }

    if (!this._isSubsequence(projected, target)) {
      return false;
    }

    const prefix = this._fixedPrefix(sent);
    if (!target.startsWith(prefix)) {
      return false;
    }

    const suffix = this._fixedSuffix(sent);
    if (!target.endsWith(suffix)) {
      return false;
    }

    const unresolved = sent.some((sym) => this.isNonTerminal(sym));
    if (!unresolved) {
      return this._sentStr(sent) === target;
    }

    return true;
  }

  _isSubsequence(needle, haystack) {
    if (!needle) {
      return true;
    }

    let i = 0;
    for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
      if (needle[i] === haystack[j]) {
        i += 1;
      }
    }
    return i === needle.length;
  }

  _getNonTerminalIndex(sent, leftmost) {
    if (leftmost) {
      return sent.findIndex((sym) => this.isNonTerminal(sym));
    }

    for (let i = sent.length - 1; i >= 0; i -= 1) {
      if (this.isNonTerminal(sent[i])) {
        return i;
      }
    }

    return -1;
  }

  _compactSententialForm(sent) {
    const cleaned = sent.filter((sym) => sym !== this.EPSILON);
    return cleaned.length ? cleaned : [this.EPSILON];
  }

  _scoreState(sent, target) {
    const projectedLength = this._terminalProjection(sent).length;
    const minLength = this._sentMinLength(sent);
    const pending = sent.filter((sym) => this.isNonTerminal(sym)).length;
    const fixedCoverage = this._fixedPrefix(sent).length + this._fixedSuffix(sent).length;
    return (
      Math.abs(target.length - minLength) * 8 +
      pending * 5 +
      (target.length - projectedLength) * 2 +
      sent.length -
      fixedCoverage * 3
    );
  }

  _formatRule(lhs, alt) {
    return `${lhs} ${this.ARROW} ${alt.join(' ')}`;
  }

  _parseRuleLabel(ruleText) {
    const parts = String(ruleText || '').split(this.ARROW);
    if (parts.length !== 2) {
      return null;
    }

    return {
      lhs: parts[0].trim(),
      rhsSymbols: this._tokenize(parts[1].trim()),
    };
  }

  _makeNode(symbol) {
    if (symbol === this.EPSILON) {
      return { label: this.EPSILON, type: 'epsilon', children: [] };
    }

    if (this.isNonTerminal(symbol)) {
      return { label: symbol, type: 'nonterminal', children: [] };
    }

    return { label: symbol, type: 'terminal', children: [] };
  }
}

if (typeof window !== 'undefined') {
  window.CFGEngine = CFGEngine;
} else {
  globalThis.CFGEngine = CFGEngine;
}
