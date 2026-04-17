"use client";

import { useState, useEffect, useRef, useCallback } from "react";

// ── Constants ─────────────────────────────────────────────────────────────

const ROWS = 12;
const COLS = 6;
const SPAWN_COL = 2;
const SPAWN_ROW = 1;
const POP_THRESHOLD = 4;

type Color = "R" | "G" | "B" | "Y" | "P";
const COLORS: Color[] = ["R", "G", "B", "Y", "P"];

const PUYO: Record<Color, { bg: string; hi: string; glow: string; face: string }> = {
  R: { bg: "#dc2626", hi: "#fca5a5", glow: "rgba(220,38,38,0.75)", face: "😠" },
  G: { bg: "#16a34a", hi: "#86efac", glow: "rgba(22,163,74,0.75)",  face: "😊" },
  B: { bg: "#2563eb", hi: "#93c5fd", glow: "rgba(37,99,235,0.75)",  face: "😢" },
  Y: { bg: "#ca8a04", hi: "#fde68a", glow: "rgba(202,138,4,0.75)",  face: "😄" },
  P: { bg: "#7c3aed", hi: "#c4b5fd", glow: "rgba(124,58,237,0.75)", face: "😯" },
};

const CHAIN_BONUSES = [0, 0, 8, 16, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352];
const COLOR_BONUSES: Record<number, number> = { 1: 0, 2: 3, 3: 6, 4: 12, 5: 24 };

type Cell = Color | null;
type Board = Cell[][];
type Rot = 0 | 1 | 2 | 3;

// Rotation: 0=sub above pivot, 1=sub right, 2=sub below, 3=sub left
const ROT_DELTA: [number, number][] = [[-1, 0], [0, 1], [1, 0], [0, -1]];

interface Pair {
  row: number;
  col: number;
  rot: Rot;
  c1: Color; // pivot
  c2: Color; // sub (orbits around pivot)
}

// ── Pure Game Functions ───────────────────────────────────────────────────

function emptyBoard(): Board {
  return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null));
}

function randColor(): Color {
  return COLORS[Math.floor(Math.random() * COLORS.length)];
}

function newPair(): Pair {
  return { row: SPAWN_ROW, col: SPAWN_COL, rot: 0, c1: randColor(), c2: randColor() };
}

function subPos(p: Pair): [number, number] {
  const [dr, dc] = ROT_DELTA[p.rot];
  return [p.row + dr, p.col + dc];
}

function cellFree(board: Board, r: number, c: number): boolean {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === null;
}

function pairValid(board: Board, p: Pair): boolean {
  const [sr, sc] = subPos(p);
  return cellFree(board, p.row, p.col) && cellFree(board, sr, sc);
}

function placePair(board: Board, p: Pair): Board {
  const next = board.map((r) => [...r]);
  const [sr, sc] = subPos(p);
  next[p.row][p.col] = p.c1;
  next[sr][sc] = p.c2;
  return next;
}

function applyGravity(board: Board): Board {
  const next = emptyBoard();
  for (let c = 0; c < COLS; c++) {
    const col: Color[] = [];
    for (let r = 0; r < ROWS; r++) if (board[r][c]) col.push(board[r][c] as Color);
    let r = ROWS - 1;
    for (let i = col.length - 1; i >= 0; i--) next[r--][c] = col[i];
  }
  return next;
}

function findPops(board: Board): Set<string> {
  const visited = new Set<string>();
  const pops = new Set<string>();
  const key = (r: number, c: number) => `${r},${c}`;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const k = key(r, c);
      if (!board[r][c] || visited.has(k)) continue;

      const color = board[r][c];
      const q: [number, number][] = [[r, c]];
      const group: [number, number][] = [];
      const seen = new Set<string>([k]);

      while (q.length) {
        const [cr, cc] = q.shift()!;
        group.push([cr, cc]);
        visited.add(key(cr, cc));
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as [number, number][]) {
          const nr = cr + dr, nc = cc + dc;
          const nk = key(nr, nc);
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && !seen.has(nk) && board[nr][nc] === color) {
            seen.add(nk);
            q.push([nr, nc]);
          }
        }
      }

      if (group.length >= POP_THRESHOLD) {
        for (const [gr, gc] of group) pops.add(key(gr, gc));
      }
    }
  }
  return pops;
}

function removePops(board: Board, pops: Set<string>): Board {
  return board.map((row, r) => row.map((cell, c) => (pops.has(`${r},${c}`) ? null : cell)));
}

function calcScore(popCount: number, chain: number, colorCount: number): number {
  const cb = CHAIN_BONUSES[Math.min(chain, CHAIN_BONUSES.length - 1)];
  const colorB = COLOR_BONUSES[Math.min(colorCount, 5)] ?? 24;
  return 10 * popCount * Math.max(1, cb + colorB);
}

function calcGhostRow(board: Board, pair: Pair): number {
  let row = pair.row;
  while (pairValid(board, { ...pair, row: row + 1 })) row++;
  return row;
}

// ── Game State ────────────────────────────────────────────────────────────

type Phase = "idle" | "falling" | "resolving" | "gameover";

interface GS {
  board: Board;
  current: Pair | null;
  next: Pair;
  score: number;
  highScore: number;
  level: number;
  totalPops: number;
  chain: number;
  phase: Phase;
  poppingCells: Set<string>;
}

function initGS(): GS {
  return {
    board: emptyBoard(),
    current: null,
    next: newPair(),
    score: 0,
    highScore: 0,
    level: 1,
    totalPops: 0,
    chain: 0,
    phase: "idle",
    poppingCells: new Set(),
  };
}

// ── Component ─────────────────────────────────────────────────────────────

export default function PuyoPuyo() {
  const gsRef = useRef<GS>(initGS());
  const [, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const render = useCallback(() => setTick((t) => t + 1), []);

  const clearTimers = useCallback(() => {
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
  }, []);

  const resolveChain = useCallback((board: Board, chainNum: number) => {
    const g = gsRef.current;
    const pops = findPops(board);

    if (pops.size >= POP_THRESHOLD) {
      const colors = new Set<Color>();
      for (const k of pops) {
        const [r, c] = k.split(",").map(Number);
        const col = board[r][c];
        if (col) colors.add(col);
      }
      const add = calcScore(pops.size, chainNum, colors.size);

      g.board = board;
      g.poppingCells = pops;
      g.chain = chainNum;
      g.score += add;
      g.highScore = Math.max(g.highScore, g.score);
      g.totalPops += pops.size;
      g.level = Math.floor(g.totalPops / 20) + 1;
      g.phase = "resolving";
      render();

      timeoutRef.current = setTimeout(() => {
        const settled = applyGravity(removePops(board, pops));
        g.poppingCells = new Set();
        resolveChain(settled, chainNum + 1);
      }, 450);
    } else {
      g.board = board;
      g.poppingCells = new Set();
      g.chain = 0;

      if (pairValid(board, g.next)) {
        g.current = g.next;
        g.next = newPair();
        g.phase = "falling";
        startFalling(); // eslint-disable-line @typescript-eslint/no-use-before-define
      } else {
        g.phase = "gameover";
      }
      render();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const lockCurrent = useCallback(() => {
    const g = gsRef.current;
    if (!g.current) return;
    clearTimers();
    const placed = placePair(g.board, g.current);
    const settled = applyGravity(placed);
    g.current = null;
    resolveChain(settled, 1);
  }, [clearTimers, resolveChain]);

  const startFalling = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    const g = gsRef.current;
    const ms = Math.max(80, 700 - (g.level - 1) * 50);

    intervalRef.current = setInterval(() => {
      const g = gsRef.current;
      if (g.phase !== "falling" || !g.current) return;
      const moved = { ...g.current, row: g.current.row + 1 };
      if (pairValid(g.board, moved)) {
        g.current = moved;
        render();
      } else {
        lockCurrent();
      }
    }, ms);
  }, [lockCurrent, render]);

  const startGame = useCallback(() => {
    clearTimers();
    const g = gsRef.current;
    const savedHigh = g.highScore;
    Object.assign(g, initGS());
    g.highScore = savedHigh;
    g.current = g.next;
    g.next = newPair();
    g.phase = "falling";
    startFalling();
    render();
  }, [clearTimers, startFalling, render]);

  // Keyboard controls
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const g = gsRef.current;

      if (g.phase === "idle" || g.phase === "gameover") {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); startGame(); }
        return;
      }

      if (g.phase !== "falling" || !g.current) return;
      e.preventDefault();

      const tryMove = (p: Pair) => {
        if (pairValid(g.board, p)) { g.current = p; render(); return true; }
        return false;
      };

      const rotateWith = (rot: Rot) => {
        const rotated = { ...g.current!, rot };
        if (tryMove(rotated)) return;
        if (tryMove({ ...rotated, col: rotated.col - 1 })) return;
        if (tryMove({ ...rotated, col: rotated.col + 1 })) return;
        tryMove({ ...rotated, row: rotated.row - 1 });
      };

      switch (e.key) {
        case "ArrowLeft":  tryMove({ ...g.current, col: g.current.col - 1 }); break;
        case "ArrowRight": tryMove({ ...g.current, col: g.current.col + 1 }); break;
        case "ArrowDown": {
          if (!tryMove({ ...g.current, row: g.current.row + 1 })) lockCurrent();
          break;
        }
        case "ArrowUp": case "z": case "Z":
          rotateWith(((g.current.rot + 1) % 4) as Rot); break;
        case "x": case "X":
          rotateWith(((g.current.rot + 3) % 4) as Rot); break;
        case " ": {
          const ghostRow = calcGhostRow(g.board, g.current);
          g.current = { ...g.current, row: ghostRow };
          render();
          timeoutRef.current = setTimeout(lockCurrent, 60);
          break;
        }
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [startGame, lockCurrent, render]);

  useEffect(() => clearTimers, [clearTimers]);

  // ── Render ──────────────────────────────────────────────────────────────

  const g = gsRef.current;

  // Build display board with current pair overlaid
  const display: Board = g.board.map((r) => [...r]);
  if (g.current) {
    const { row, col, c1 } = g.current;
    const [sr, sc] = subPos(g.current);
    if (row >= 0 && row < ROWS) display[row][col] = c1;
    if (sr >= 0 && sr < ROWS && sc >= 0 && sc < COLS) display[sr][sc] = g.current.c2;
  }

  // Ghost piece positions
  const ghostCells = new Set<string>();
  if (g.current && g.phase === "falling") {
    const ghostRow = calcGhostRow(g.board, g.current);
    if (ghostRow !== g.current.row) {
      const ghost = { ...g.current, row: ghostRow };
      const [gsr, gsc] = subPos(ghost);
      ghostCells.add(`${ghostRow},${ghost.col}`);
      if (gsr >= 0 && gsr < ROWS) ghostCells.add(`${gsr},${gsc}`);
    }
  }

  const CELL = 40;

  const renderCell = (color: Color | null, key: string, opts?: { popping?: boolean; ghost?: boolean }) => {
    const isPopping = opts?.popping ?? false;
    const isGhost = opts?.ghost ?? false;

    if (!color && !isGhost) {
      return (
        <div
          key={key}
          style={{ width: CELL, height: CELL, background: "rgba(255,255,255,0.025)", borderRadius: 8 }}
        />
      );
    }

    if (isGhost && !color) {
      return (
        <div
          key={key}
          style={{
            width: CELL, height: CELL, borderRadius: 12,
            border: "2px dashed rgba(255,255,255,0.2)",
            opacity: 0.5,
          }}
        />
      );
    }

    const p = PUYO[color!];
    return (
      <div
        key={key}
        style={{
          width: CELL, height: CELL, borderRadius: 12,
          background: `radial-gradient(circle at 35% 30%, ${p.hi}, ${p.bg})`,
          border: `2px solid ${p.hi}`,
          boxShadow: `0 0 10px ${p.glow}, inset 0 1px 2px rgba(255,255,255,0.25)`,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 20,
          transform: isPopping ? "scale(1.25)" : "scale(1)",
          opacity: isPopping ? 0.25 : 1,
          transition: "transform 0.15s ease, opacity 0.15s ease",
          userSelect: "none",
          cursor: "default",
        }}
      >
        {p.face}
      </div>
    );
  };

  // Next pair preview (4 rows x 1 col, sub above pivot)
  const nextDisplay: (Color | null)[] = [g.next.c2, g.next.c1];

  // Touch button handler factory
  const touchBtn = (action: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); action(); },
  });

  const handleTouchLeft = () => {
    const g = gsRef.current;
    if (g.phase !== "falling" || !g.current) return;
    const moved = { ...g.current, col: g.current.col - 1 };
    if (pairValid(g.board, moved)) { g.current = moved; render(); }
  };
  const handleTouchRight = () => {
    const g = gsRef.current;
    if (g.phase !== "falling" || !g.current) return;
    const moved = { ...g.current, col: g.current.col + 1 };
    if (pairValid(g.board, moved)) { g.current = moved; render(); }
  };
  const handleTouchRotateCW = () => {
    const g = gsRef.current;
    if (g.phase !== "falling" || !g.current) return;
    const rot = ((g.current.rot + 1) % 4) as Rot;
    const rotated = { ...g.current, rot };
    if (pairValid(g.board, rotated)) { g.current = rotated; render(); return; }
    const kick1 = { ...rotated, col: rotated.col - 1 };
    const kick2 = { ...rotated, col: rotated.col + 1 };
    if (pairValid(g.board, kick1)) { g.current = kick1; render(); return; }
    if (pairValid(g.board, kick2)) { g.current = kick2; render(); }
  };
  const handleTouchDown = () => {
    const g = gsRef.current;
    if (g.phase !== "falling" || !g.current) return;
    const moved = { ...g.current, row: g.current.row + 1 };
    if (pairValid(g.board, moved)) { g.current = moved; render(); } else { lockCurrent(); }
  };
  const handleTouchDrop = () => {
    const g = gsRef.current;
    if (g.phase !== "falling" || !g.current) return;
    const ghostRow = calcGhostRow(g.board, g.current);
    g.current = { ...g.current, row: ghostRow };
    render();
    setTimeout(lockCurrent, 60);
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(135deg, #0a0a14 0%, #0f0a1e 50%, #0a0a14 100%)",
        padding: "16px",
        gap: 16,
      }}
    >
      {/* Header */}
      <div style={{ textAlign: "center", marginBottom: 4 }}>
        <h1 style={{
          fontSize: 28, fontWeight: 900, letterSpacing: "0.05em",
          background: "linear-gradient(90deg, #f472b6, #a78bfa, #60a5fa)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          margin: 0,
        }}>
          ぷよぷよ
        </h1>
      </div>

      {/* Game area */}
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>

        {/* Board */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${COLS}, ${CELL}px)`,
            gridTemplateRows: `repeat(${ROWS}, ${CELL}px)`,
            gap: 2,
            padding: 8,
            background: "rgba(0,0,0,0.7)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 16,
            boxShadow: "0 0 40px rgba(0,0,0,0.8), inset 0 0 30px rgba(0,0,0,0.5)",
          }}
        >
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => {
              const key = `${r}-${c}`;
              const isPopping = g.poppingCells.has(`${r},${c}`);
              const isGhost = ghostCells.has(`${r},${c}`) && !display[r][c];
              return renderCell(display[r][c], key, { popping: isPopping, ghost: isGhost });
            })
          )}
        </div>

        {/* Side panel */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 120 }}>
          {/* Score */}
          <div style={{
            background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "10px 14px",
          }}>
            <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 2 }}>Score</div>
            <div style={{ color: "#fff", fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {g.score.toLocaleString()}
            </div>
          </div>

          {/* High Score */}
          <div style={{
            background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "10px 14px",
          }}>
            <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 2 }}>Best</div>
            <div style={{ color: "#fbbf24", fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {g.highScore.toLocaleString()}
            </div>
          </div>

          {/* Level */}
          <div style={{
            background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "10px 14px",
          }}>
            <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 2 }}>Level</div>
            <div style={{ color: "#a78bfa", fontSize: 22, fontWeight: 700 }}>{g.level}</div>
          </div>

          {/* Chain */}
          <div style={{
            background: g.chain > 1 ? "rgba(251,191,36,0.1)" : "rgba(0,0,0,0.5)",
            border: g.chain > 1 ? "1px solid rgba(251,191,36,0.4)" : "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "10px 14px",
            transition: "all 0.2s ease",
            minHeight: 60,
            display: "flex", flexDirection: "column", justifyContent: "center",
          }}>
            <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 2 }}>Chain</div>
            <div style={{
              color: g.chain > 1 ? "#fbbf24" : "rgba(255,255,255,0.2)",
              fontSize: g.chain > 1 ? 28 : 22, fontWeight: 900,
              transition: "all 0.2s ease",
            }}>
              {g.chain > 0 ? `${g.chain}×` : "—"}
            </div>
          </div>

          {/* Next piece */}
          <div style={{
            background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "10px 14px",
          }}>
            <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>Next</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {nextDisplay.map((color, i) => (
                <div key={i} style={{ width: CELL, height: CELL }}>
                  {renderCell(color, `next-${i}`)}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Touch Controls */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, marginTop: 8 }}>
        <div style={{ display: "flex", gap: 8 }}>
          {[
            { label: "↑ Rotate", action: handleTouchRotateCW },
          ].map(({ label, action }) => (
            <button
              key={label}
              {...touchBtn(action)}
              style={{
                width: 100, height: 44,
                background: "rgba(124,58,237,0.3)", border: "1px solid rgba(124,58,237,0.5)",
                borderRadius: 10, color: "#e9d5ff", fontSize: 14, fontWeight: 600,
                cursor: "pointer", touchAction: "none",
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {[
            { label: "◀", action: handleTouchLeft },
            { label: "▼", action: handleTouchDown },
            { label: "▶", action: handleTouchRight },
          ].map(({ label, action }) => (
            <button
              key={label}
              {...touchBtn(action)}
              style={{
                width: 60, height: 50,
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 10, color: "#e2e8f0", fontSize: 20,
                cursor: "pointer", touchAction: "none",
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          {...touchBtn(handleTouchDrop)}
          style={{
            width: 188, height: 40,
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 10, color: "#94a3b8", fontSize: 13, fontWeight: 600,
            cursor: "pointer", touchAction: "none",
          }}
        >
          ⬇ Hard Drop (Space)
        </button>
      </div>

      {/* Keyboard hint */}
      <div style={{
        color: "rgba(255,255,255,0.2)", fontSize: 11, textAlign: "center",
        letterSpacing: "0.05em",
      }}>
        ← → Move · ↓ Soft drop · ↑ / Z Rotate · Space Hard drop
      </div>

      {/* Idle overlay */}
      {g.phase === "idle" && (
        <div style={{
          position: "fixed", inset: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "rgba(0,0,0,0.8)",
          backdropFilter: "blur(4px)",
        }}>
          <div style={{ textAlign: "center" }}>
            <h1 style={{
              fontSize: 64, fontWeight: 900, margin: "0 0 8px",
              background: "linear-gradient(135deg, #f472b6, #a78bfa, #60a5fa, #34d399)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
              letterSpacing: "0.05em",
            }}>
              ぷよぷよ
            </h1>
            <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 16, margin: "0 0 32px", letterSpacing: "0.2em" }}>
              PUYO PUYO
            </p>
            <button
              onClick={startGame}
              style={{
                padding: "16px 48px",
                background: "linear-gradient(135deg, #7c3aed, #4f46e5)",
                border: "none", borderRadius: 16,
                color: "#fff", fontSize: 18, fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 0 30px rgba(124,58,237,0.5), 0 4px 16px rgba(0,0,0,0.4)",
                transition: "transform 0.1s ease",
              }}
              onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.05)"}
              onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
            >
              Start Game
            </button>
            <p style={{ color: "rgba(255,255,255,0.2)", fontSize: 12, marginTop: 16 }}>
              Press Enter or Space to start
            </p>
          </div>
        </div>
      )}

      {/* Game Over overlay */}
      {g.phase === "gameover" && (
        <div style={{
          position: "fixed", inset: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "rgba(0,0,0,0.75)",
          backdropFilter: "blur(4px)",
        }}>
          <div style={{
            textAlign: "center",
            background: "rgba(10,10,20,0.95)",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 24, padding: "48px 56px",
            boxShadow: "0 0 60px rgba(0,0,0,0.8)",
          }}>
            <h2 style={{ fontSize: 40, fontWeight: 900, color: "#f87171", margin: "0 0 16px", letterSpacing: "0.05em" }}>
              Game Over
            </h2>
            <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 14, margin: "0 0 8px" }}>
              Score: <span style={{ color: "#fff", fontWeight: 700, fontSize: 20 }}>{g.score.toLocaleString()}</span>
            </p>
            <p style={{ color: "rgba(255,255,255,0.3)", fontSize: 13, margin: "0 0 24px" }}>
              Best: <span style={{ color: "#fbbf24", fontWeight: 700 }}>{g.highScore.toLocaleString()}</span>
            </p>
            {g.score > 0 && g.score >= g.highScore && (
              <p style={{ color: "#fbbf24", fontWeight: 700, fontSize: 14, margin: "0 0 24px" }}>
                ✨ New High Score!
              </p>
            )}
            <button
              onClick={startGame}
              style={{
                padding: "14px 40px",
                background: "linear-gradient(135deg, #7c3aed, #4f46e5)",
                border: "none", borderRadius: 14,
                color: "#fff", fontSize: 16, fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 0 20px rgba(124,58,237,0.4)",
                transition: "transform 0.1s ease",
              }}
              onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.05)"}
              onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
            >
              Play Again
            </button>
            <p style={{ color: "rgba(255,255,255,0.2)", fontSize: 12, marginTop: 12 }}>
              Press Enter or Space
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
