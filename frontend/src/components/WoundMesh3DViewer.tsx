import React, { useEffect, useRef, useState } from 'react';
import { Layers, RotateCcw, Eye, Grid } from 'lucide-react';
import type { Mesh3DPayload } from '../types';

interface Props {
  mesh: Mesh3DPayload;
  maxDepthCm: number;
}

type ColorMode = 'ryb' | 'rgb' | 'depth';

function depthToRgb(depthMm: number, maxMm: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, depthMm / Math.max(1.5, maxMm)));
  // Gradiente clínico: Ciano superficial -> Amarelo -> Laranja -> Vermelho fundo da cratera
  if (t < 0.35) {
    const k = t / 0.35;
    return [0.12 + 0.15 * k, 0.68 + 0.22 * k, 0.92 - 0.35 * k];
  }
  if (t < 0.7) {
    const k = (t - 0.35) / 0.35;
    return [0.27 + 0.68 * k, 0.90 - 0.12 * k, 0.57 - 0.45 * k];
  }
  const k = (t - 0.7) / 0.3;
  return [0.95, 0.78 - 0.62 * k, 0.12 + 0.08 * k];
}

export const WoundMesh3DViewer: React.FC<Props> = ({ mesh, maxDepthCm }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [colorMode, setColorMode] = useState<ColorMode>('ryb');
  const [showWireframe, setShowWireframe] = useState<boolean>(true);
  const [showCeiling, setShowCeiling] = useState<boolean>(true);
  const [zScale, setZScale] = useState<number>(2.4);

  const rotRef = useRef({ pitch: -0.78, yaw: 0.42, zoom: 1.0 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const [, forceTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mesh || !mesh.vertices?.length) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width);
    const height = Math.max(280, rect.height);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Fundo escuro técnico com grelha subtil
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, width * 0.65);
    grad.addColorStop(0, '#10233a');
    grad.addColorStop(1, '#070d18');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const verts = mesh.vertices;
    const tris = mesh.triangles;
    const ceilingZ = mesh.ceiling_z || [];
    const isWound = mesh.is_wound_vertex || [];

    // Escala métrica automática (mm -> ecrã)
    let maxSpan = 10;
    for (let i = 0; i < verts.length; i++) {
      maxSpan = Math.max(maxSpan, Math.abs(verts[i][0]), Math.abs(verts[i][1]));
    }
    const baseScale = (Math.min(width, height) * 0.37 * rotRef.current.zoom) / maxSpan;

    const { pitch, yaw } = rotRef.current;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const camDist = 260;
    const projX = new Float32Array(verts.length);
    const projY = new Float32Array(verts.length);
    const viewZ = new Float32Array(verts.length);
    const worldX = new Float32Array(verts.length);
    const worldY = new Float32Array(verts.length);
    const worldZ = new Float32Array(verts.length);

    const ceilProjX = new Float32Array(verts.length);
    const ceilProjY = new Float32Array(verts.length);

    for (let i = 0; i < verts.length; i++) {
      const x0 = verts[i][0];
      const y0 = verts[i][1];
      const z0 = verts[i][2] * zScale;

      // Rotação Z (yaw) seguida de inclinação X (pitch)
      const xr = x0 * cosY - y0 * sinY;
      const yr = x0 * sinY + y0 * cosY;

      const yf = yr * cosP - z0 * sinP;
      const zf = yr * sinP + z0 * cosP;

      const persp = camDist / Math.max(80, camDist - zf * 0.45);
      projX[i] = width * 0.5 + xr * baseScale * persp;
      projY[i] = height * 0.52 - yf * baseScale * persp;
      viewZ[i] = zf;
      worldX[i] = xr;
      worldY[i] = yf;
      worldZ[i] = zf;

      if (showCeiling && ceilingZ.length === verts.length) {
        const zc = ceilingZ[i] * zScale;
        const yfc = yr * cosP - zc * sinP;
        const zfc = yr * sinP + zc * cosP;
        const perspC = camDist / Math.max(80, camDist - zfc * 0.45);
        ceilProjX[i] = width * 0.5 + xr * baseScale * perspC;
        ceilProjY[i] = height * 0.52 - yfc * baseScale * perspC;
      }
    }

    // Ordenação Painter's Algorithm por Z médio de cada triângulo Delaunay
    const triOrder = new Int32Array(tris.length);
    const triDepth = new Float32Array(tris.length);
    for (let t = 0; t < tris.length; t++) {
      triOrder[t] = t;
      const [i0, i1, i2] = tris[t];
      triDepth[t] = (viewZ[i0] + viewZ[i1] + viewZ[i2]) * 0.3333;
    }
    const sortedIndices = Array.from(triOrder).sort((a, b) => triDepth[a] - triDepth[b]);

    const maxMm = Math.max(2.0, maxDepthCm * 10.0);
    // Luz direcional normalizada
    const lx = -0.35;
    const ly = 0.45;
    const lz = 0.82;

    for (let idx = 0; idx < sortedIndices.length; idx++) {
      const t = sortedIndices[idx];
      const [i0, i1, i2] = tris[t];

      // Normal 3D para iluminação Lambertiana realista da cratera
      const ux = worldX[i1] - worldX[i0];
      const uy = worldY[i1] - worldY[i0];
      const uz = worldZ[i1] - worldZ[i0];
      const vx = worldX[i2] - worldX[i0];
      const vy = worldY[i2] - worldY[i0];
      const vz = worldZ[i2] - worldZ[i0];

      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }

      const diffuse = Math.max(0, nx * lx + ny * ly + nz * lz);
      const shade = 0.48 + 0.58 * diffuse;

      let c0: [number, number, number];
      if (colorMode === 'rgb') {
        c0 = mesh.rgb_colors[i0];
      } else if (colorMode === 'ryb') {
        c0 = mesh.ryb_colors[i0];
      } else {
        const woundFlag = isWound[i0] || isWound[i1] || isWound[i2];
        const craterMm = Math.max(0, (ceilingZ[i0] ?? 0) - verts[i0][2]);
        c0 = woundFlag ? depthToRgb(craterMm, maxMm) : [0.42, 0.48, 0.56];
      }

      const r = Math.min(255, Math.round(c0[0] * 255 * shade));
      const g = Math.min(255, Math.round(c0[1] * 255 * shade));
      const b = Math.min(255, Math.round(c0[2] * 255 * shade));

      ctx.beginPath();
      ctx.moveTo(projX[i0], projY[i0]);
      ctx.lineTo(projX[i1], projY[i1]);
      ctx.lineTo(projX[i2], projY[i2]);
      ctx.closePath();

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fill();

      if (showWireframe) {
        const inW = isWound[i0] && isWound[i1] && isWound[i2];
        ctx.strokeStyle = inW ? 'rgba(255,255,255,0.20)' : 'rgba(148,163,184,0.09)';
        ctx.lineWidth = 0.55;
        ctx.stroke();
      } else {
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
    }

    // Desenhar malha semitransparente do "Teto Virtual da Pele Saudável" sobre a cratera
    if (showCeiling && ceilingZ.length === verts.length) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.lineWidth = 0.65;
      for (let t = 0; t < tris.length; t += 2) {
        const [i0, i1, i2] = tris[t];
        if (!(isWound[i0] && isWound[i1] && isWound[i2])) continue;
        ctx.beginPath();
        ctx.moveTo(ceilProjX[i0], ceilProjY[i0]);
        ctx.lineTo(ceilProjX[i1], ceilProjY[i1]);
        ctx.lineTo(ceilProjX[i2], ceilProjY[i2]);
        ctx.closePath();
        ctx.stroke();
      }
    }
  }, [mesh, colorMode, showWireframe, showCeiling, zScale, maxDepthCm, forceTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    rotRef.current.yaw += dx * 0.011;
    rotRef.current.pitch = Math.max(-1.45, Math.min(-0.08, rotRef.current.pitch + dy * 0.011));
    forceTick((n) => n + 1);
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const next = rotRef.current.zoom * (e.deltaY < 0 ? 1.08 : 0.92);
    rotRef.current.zoom = Math.max(0.65, Math.min(2.4, next));
    forceTick((n) => n + 1);
  };

  const resetCamera = () => {
    rotRef.current = { pitch: -0.78, yaw: 0.42, zoom: 1.0 };
    forceTick((n) => n + 1);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden">
      {/* Barra de controlos 3D */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-800/80 bg-slate-900/70">
        <div className="flex items-center gap-1.5">
          {(
            [
              ['ryb', 'RYB 3D (Tecidos)'],
              ['depth', 'Topografia (mm)'],
              ['rgb', 'Foto Real 3D'],
            ] as [ColorMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setColorMode(mode)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                colorMode === mode
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWireframe((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border transition ${
              showWireframe
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
                : 'border-slate-700 text-slate-400'
            }`}
            title="Mostrar malha de triângulos Delaunay"
          >
            <Grid className="w-3.5 h-3.5" />
            Delaunay
          </button>
          <button
            type="button"
            onClick={() => setShowCeiling((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border transition ${
              showCeiling
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 text-slate-400'
            }`}
            title="Mostrar plano interpolado da pele saudável (teto virtual)"
          >
            <Layers className="w-3.5 h-3.5" />
            Teto Pele Intacta
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            title="Repor ângulo 3D"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas 3D */}
      <div className="relative h-80 sm:h-96 select-none touch-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="w-full h-full cursor-grab active:cursor-grabbing block"
        />

        <div className="pointer-events-none absolute top-3 left-3 rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 space-y-0.5">
          <div className="font-semibold text-cyan-300 flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" /> Malha 3D Delaunay ({mesh.triangle_count} triângulos)
          </div>
          <div className="text-slate-400">Arraste para rodar a cratera 3D • Roda/Pinça para zoom</div>
        </div>

        {showCeiling && (
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-cyan-950/75 border border-cyan-500/30 px-2.5 py-1 text-[11px] text-cyan-200">
            Grelha Ciano = Plano Virtual da Pele Saudável (Referência Volume cm³)
          </div>
        )}
      </div>

      {/* Controlo de Exagero Vertical para inspeção de úlceras superficiais */}
      <div className="flex items-center justify-between gap-4 px-4 py-2 border-t border-slate-800/80 bg-slate-900/50 text-xs">
        <span className="text-slate-400">Amplificação vertical da cratera (eixo Z):</span>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={1}
            max={5}
            step={0.2}
            value={zScale}
            onChange={(e) => setZScale(parseFloat(e.target.value))}
            className="w-28 accent-cyan-400"
          />
          <span className="font-mono text-cyan-300 w-9 text-right">{zScale.toFixed(1)}×</span>
        </div>
      </div>
    </div>
  );
};
