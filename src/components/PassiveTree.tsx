import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NodeKind, type TreeData, type TreeNode } from "../lib/tree/types";

interface Props {
  tree: TreeData;
  allocated: Set<number>;
  /** Node id -> weapon set number, for PoE2 weapon-swap passive points. */
  weaponSetOf: Map<number, number>;
  /** Ascendancy whose area is shown, e.g. "Witch2". Other ascendancies are hidden. */
  ascendancyId?: string;
}

interface View {
  scale: number;
  x: number; // screen offset in CSS px
  y: number;
}

const RADIUS: Record<NodeKind, number> = {
  [NodeKind.Normal]: 26,
  [NodeKind.Attribute]: 24,
  [NodeKind.Notable]: 42,
  [NodeKind.Keystone]: 58,
  [NodeKind.Jewel]: 38,
  [NodeKind.ClassStart]: 70,
  [NodeKind.AscendancyStart]: 34,
};

const COLORS = {
  bg: "#0d0f14",
  edge: "#2c313c",
  edgeOn: "#c8a35a",
  node: "#3a4050",
  nodeStroke: "#555d70",
  on: "#e2b960",
  set1: "#e0675a",
  set2: "#5ec27a",
  selected: "#ffffff",
};

const MIN_SCALE = 0.005;
const MAX_SCALE = 0.6;

export function PassiveTree({ tree, allocated, weaponSetOf, ascendancyId }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View>({ scale: 0.02, x: 0, y: 0 });
  const frame = useRef(0);
  const [selected, setSelected] = useState<string | null>(null);

  // Nodes to draw: the main tree plus the build's own ascendancy.
  const visible = useMemo(() => {
    const list: [string, TreeNode][] = [];
    for (const [id, n] of Object.entries(tree.nodes)) {
      if (n.a && n.a !== ascendancyId) continue;
      list.push([id, n]);
    }
    return list;
  }, [tree, ascendancyId]);

  const visibleEdges = useMemo(
    () =>
      tree.edges.filter((e) => {
        const a = tree.nodes[e[0]];
        const b = tree.nodes[e[1]];
        return (!a.a || a.a === ascendancyId) && (!b.a || b.a === ascendancyId);
      }),
    [tree, ascendancyId],
  );

  const draw = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { scale, x, y } = viewRef.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y);

    const px = 1 / scale; // one CSS pixel in tree units
    const drawEdges = (on: boolean) => {
      ctx.beginPath();
      for (const e of visibleEdges) {
        const isOn = allocated.has(e[0]) && allocated.has(e[1]);
        if (isOn !== on) continue;
        const a = tree.nodes[e[0]];
        const b = tree.nodes[e[1]];
        if (e.length === 4) {
          const [, , cx, cy] = e;
          const r = Math.hypot(a.x - cx, a.y - cy);
          const a1 = Math.atan2(a.y - cy, a.x - cx);
          let a2 = Math.atan2(b.y - cy, b.x - cx);
          let d = a2 - a1;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          a2 = a1 + d;
          ctx.moveTo(a.x, a.y);
          ctx.arc(cx, cy, r, a1, a2, d < 0);
        } else {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
      ctx.lineWidth = Math.max(on ? 14 : 8, (on ? 2.5 : 1) * px);
      ctx.strokeStyle = on ? COLORS.edgeOn : COLORS.edge;
      ctx.stroke();
    };
    drawEdges(false);
    drawEdges(true);

    for (const [id, n] of visible) {
      const nid = Number(id);
      const r = Math.max(RADIUS[n.k], (n.k === NodeKind.Normal || n.k === NodeKind.Attribute ? 1.5 : 3) * px);
      const on = allocated.has(nid);
      const set = weaponSetOf.get(nid);
      ctx.beginPath();
      if (n.k === NodeKind.Jewel) {
        ctx.rect(n.x - r, n.y - r, 2 * r, 2 * r);
      } else {
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = on ? (set === 1 ? COLORS.set1 : set === 2 ? COLORS.set2 : COLORS.on) : COLORS.node;
      ctx.fill();
      if (n.k === NodeKind.Notable || n.k === NodeKind.Keystone || n.k === NodeKind.ClassStart) {
        ctx.lineWidth = Math.max(6, 1 * px);
        ctx.strokeStyle = on ? "#fff2cc" : COLORS.nodeStroke;
        ctx.stroke();
      }
      if (id === selected) {
        ctx.lineWidth = Math.max(10, 2 * px);
        ctx.strokeStyle = COLORS.selected;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 3 * px, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, [tree, visible, visibleEdges, allocated, weaponSetOf, selected]);

  const requestDraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  /** Fits the view on the allocated nodes (or the whole tree when nothing is allocated). */
  const fit = useCallback(
    (all = false) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [id, n] of visible) {
        if (!all && !allocated.has(Number(id))) continue;
        if (!all && n.a) continue; // ascendancy area sits far from the main tree
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x);
        maxY = Math.max(maxY, n.y);
      }
      if (!Number.isFinite(minX)) return fit(true);
      const pad = 600;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(w / (maxX - minX + 2 * pad), h / (maxY - minY + 2 * pad))));
      viewRef.current = { scale, x: w / 2 - ((minX + maxX) / 2) * scale, y: h / 2 - ((minY + maxY) / 2) * scale };
      requestDraw();
    },
    [visible, allocated, requestDraw],
  );

  const focusAscendancy = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap || !ascendancyId) return;
    const pts = visible.filter(([, n]) => n.a === ascendancyId).map(([, n]) => n);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    const scale = Math.min(MAX_SCALE, Math.min(w / (maxX - minX + 600), h / (maxY - minY + 600)));
    viewRef.current = { scale, x: w / 2 - ((minX + maxX) / 2) * scale, y: h / 2 - ((minY + maxY) / 2) * scale };
    requestDraw();
  }, [visible, ascendancyId, requestDraw]);

  // Size the canvas to its container.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(wrap.clientWidth * dpr);
      canvas.height = Math.round(wrap.clientHeight * dpr);
      requestDraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [requestDraw]);

  useEffect(() => fit(), [fit]);
  useEffect(() => requestDraw(), [requestDraw]);

  // Pan, pinch-zoom, wheel-zoom and tap-to-inspect.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinchDist = 0;

    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const zoomAt = (factor: number, sx: number, sy: number) => {
      const v = viewRef.current;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
      const k = scale / v.scale;
      viewRef.current = { scale, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
      requestDraw();
    };
    const pick = (sx: number, sy: number) => {
      const v = viewRef.current;
      const tx = (sx - v.x) / v.scale;
      const ty = (sy - v.y) / v.scale;
      const tolerance = 14 / v.scale; // finger-sized
      let best: string | null = null;
      let bestD = Infinity;
      for (const [id, n] of visible) {
        const d = Math.hypot(n.x - tx, n.y - ty) - RADIUS[n.k];
        if (d < tolerance && d < bestD) {
          best = id;
          bestD = d;
        }
      }
      setSelected(best);
    };

    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      moved = 0;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 1) {
        const v = viewRef.current;
        viewRef.current = { ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y };
        moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
        requestDraw();
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0) zoomAt(dist / pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinchDist = dist;
        moved += 100;
      }
    };
    const up = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (p && pointers.size === 0 && moved < 8) pick(p.x, p.y);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    };

    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
    };
  }, [visible, requestDraw]);

  const zoomButton = (factor: number) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const v = viewRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
    const k = scale / v.scale;
    const cx = wrap.clientWidth / 2;
    const cy = wrap.clientHeight / 2;
    viewRef.current = { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    requestDraw();
  };

  const node = selected ? tree.nodes[selected] : null;

  return (
    <div className="tree">
      <div className="tree-toolbar">
        <button type="button" onClick={() => fit()}>Fit build</button>
        {ascendancyId && (
          <button type="button" onClick={focusAscendancy}>Ascendancy</button>
        )}
        <button type="button" onClick={() => fit(true)}>Whole tree</button>
        <span className="spacer" />
        <button type="button" aria-label="Zoom out" onClick={() => zoomButton(1 / 1.5)}>−</button>
        <button type="button" aria-label="Zoom in" onClick={() => zoomButton(1.5)}>+</button>
      </div>
      <div className="tree-canvas" ref={wrapRef}>
        <canvas ref={canvasRef} aria-label="Passive skill tree" />
      </div>
      <div className="tree-legend">
        <span><i style={{ background: COLORS.on }} /> Allocated</span>
        <span><i style={{ background: COLORS.set1 }} /> Weapon set 1</span>
        <span><i style={{ background: COLORS.set2 }} /> Weapon set 2</span>
        <span className="hint">Drag to move, pinch or scroll to zoom, tap a node for details.</span>
      </div>
      {node && (
        <div className="node-info">
          <strong>{node.n}</strong>
          {allocated.has(Number(selected)) ? <span className="tag on">allocated</span> : <span className="tag">not allocated</span>}
          {node.s?.length ? (
            <ul>{node.s.map((s, i) => <li key={i}>{s}</li>)}</ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
