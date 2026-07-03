# CFG Explorer - Grammar Studio

A browser-based workspace for exploring **Context-Free Grammars**. Paste a grammar, enter a string, and watch leftmost/rightmost derivations and animated parse trees come to life - step by step.

## Features

- **Derivation engine** — computes leftmost, rightmost, or side-by-side derivations with configurable search limits to keep the UI responsive
- **Ambiguity detection** — finds multiple leftmost derivations for the same string and flags the grammar as ambiguous
- **Animated parse trees** — trees grow level-by-level on an SVG canvas with replay, zoom in/out, and reset controls
- **Step-by-step playback** — pause, resume, replay, and manually step through any derivation panel
- **Grammar summary** — displays every production family and a colour-coded terminal/non-terminal legend
- **Six built-in examples** — load instantly and explore classic grammars (see [Examples](#examples))
- **Responsive sidebar** — collapses on mobile; keyboard shortcut `Ctrl + Enter` runs the workspace from anywhere
- **Reduced-motion support** — respects the OS `prefers-reduced-motion` setting
- **Interactive UI**: Sidebar navigation and example grammars

## Getting Started

No build step or dependencies required. Just open `index.html` in any modern browser.

## Usage

1. **Enter a grammar** in the *Production rules* textarea (one rule per line).
2. **Set the start symbol** (defaults to `S`).
3. **Type the input string** you want to derive.
4. **Choose a derivation mode** — Leftmost, Rightmost, or Compare both.
5. Click **Derive and visualize** (or press `Ctrl + Enter`).

Results appear in four sections below: Grammar summary → Ambiguity analysis → Derivation panels → Parse tree canvas.


## Grammar Syntax

| Element | Accepted formats |
| Rule arrow | `→`, `->`, `::=`, `:` |
| Alternatives | `\|` |
| Non-terminals | Any uppercase letter or uppercase-led token (e.g. `S`, `E`, `T1`, `NP`) |
| Terminals | Lowercase letters, digits, symbols |
| Empty string | `ε`, `epsilon`, or `lambda` |
| Comments | Lines starting with `//` or `#` are ignored |

**Example:**
```
S → a S b | ε
E → E + T | T
T → T * F | F
F → ( E ) | id
```

## Examples

| Name | Grammar | Default input | Notes |
| a^n b^n | `S → a S b \| ε` | `aabb` | Classic balanced-pair grammar |
| Palindrome | `S → a S a \| b S b \| a \| b \| ε` | `abba` | Mirror expansion from centre |
| Arithmetic | `E → E+T \| T`, `T → T*F \| F`, `F → (E) \| id` | `id+id*id` | Operator precedence & grouping |
| Balanced braces | `S → { S } S \| ε` | `{{}}` | Nested structure with ε exit |
| Ambiguous | `S → S+S \| S*S \| a \| b \| c` | `a+b*c` | Same string, multiple parse trees |
| Multi-tree | `S → S S \| a S b \| a b` | `ababab` | Two structurally distinct parse trees |
