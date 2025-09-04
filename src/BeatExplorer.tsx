import React, { useEffect, useMemo, useRef, useState } from "react";

// Beat Explorer — Clean Copy with Full-Octave Dissonance
// Self-contained React+TS single-file component.
// Features:
//  - Two tones: base f1 and swept f2 (continuous or 12‑TET snapped)
//  - Audio via Web Audio API
//  - Envelope preview for two tones
//  - Sensory dissonance curve for current span (Sethares)
//  - Full-octave (0–1200¢) dissonance map with classic interval markers
//  - Optional harmonic timbre using a 1/n rolloff (partials adjustable)

// ---------------- Helpers ----------------
const NOTES_12TET = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"] as const;

type NoteName = typeof NOTES_12TET[number];

function freqFromNoteName(name: NoteName, octave: number) {
  const idx = NOTES_12TET.indexOf(name);
  const midi = (octave + 1) * 12 + idx; // C-1 = 0
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function ratioFromCents(cents: number) { return Math.pow(2, cents / 1200); }
function centsBetween(f1: number, f2: number) { return 1200 * Math.log2(f2 / f1); }

// Create a PeriodicWave with partials ~ 1/n
function createHarmonicPeriodicWave(ctx: AudioContext, partials = 16) {
  const real = new Float32Array(partials + 1);
  const imag = new Float32Array(partials + 1);
  real[0] = 0;
  for (let n = 1; n <= partials; n++) imag[n] = 1 / n;
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

// ---------------- Sethares-style sensory dissonance ----------------
function roughnessPair(fi: number, fj: number, ai: number, aj: number) {
  const b1 = 3.5, b2 = 5.75;
  const fmin = Math.min(fi, fj);
  const s = 0.24 / (0.021 * fmin + 19.0); // ~ critical bandwidth scale
  const x = Math.abs(fi - fj) * s;
  return ai * aj * (Math.exp(-b1 * x) - Math.exp(-b2 * x));
}

function harmonicSpectrum(f0: number, nPartials: number, rolloff = 1.0) {
  const freqs: number[] = []; const amps: number[] = [];
  let sum = 0;
  for (let n = 1; n <= nPartials; n++) {
    const a = 1 / Math.pow(n, rolloff); amps.push(a); freqs.push(f0 * n); sum += a;
  }
  for (let i = 0; i < amps.length; i++) amps[i] /= sum || 1;
  return { freqs, amps };
}

function dissonanceTwoTones(f1: number, f2: number, nPartials = 16, rolloff = 1.0) {
  const np = Math.max(1, Math.floor(nPartials));
  const { freqs: F1, amps: A1 } = harmonicSpectrum(f1, np, rolloff);
  const { freqs: F2, amps: A2 } = harmonicSpectrum(f2, np, rolloff);
  let D = 0;
  for (let i = 0; i < F1.length; i++) {
    for (let j = 0; j < F2.length; j++) {
      D += roughnessPair(F1[i], F2[j], A1[i], A2[j]);
    }
  }
  return D;
}

// Helper function to get note name from frequency
function getNoteNameFromFreq(freq: number): string {
  const midi = Math.round(12 * Math.log2(freq / 440) + 69);
  const noteIndex = midi % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTES_12TET[noteIndex]}${octave}`;
}

// ---------------- Component ----------------
export default function BeatExplorer() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [snap12, setSnap12] = useState(false);
  const [baseName, setBaseName] = useState<NoteName>("A");
  const [baseOct, setBaseOct] = useState(4);
  const [sweepCents, setSweepCents] = useState(700); // ~perfect fifth
  const [spanCents, setSpanCents] = useState(1200); // slider span
  const [a1, setA1] = useState(0.8);
  const [a2, setA2] = useState(0.8);
  const [timbre, setTimbre] = useState<"sine" | "harmonics">("sine");
  const [partials, setPartials] = useState(12);
  const [showEnvelope, setShowEnvelope] = useState(false);
  const [showOctaveMap, setShowOctaveMap] = useState(false);

  // Audio nodes
  const audioRef = useRef<AudioContext | null>(null);
  const osc1Ref = useRef<OscillatorNode | null>(null);
  const osc2Ref = useRef<OscillatorNode | null>(null);
  const gain1Ref = useRef<GainNode | null>(null);
  const gain2Ref = useRef<GainNode | null>(null);

  // Canvases
  const envCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const envRafRef = useRef<number | null>(null);
  const disCanvasRef = useRef<HTMLCanvasElement | null>(null); // span-dependent
  const fullDisCanvasRef = useRef<HTMLCanvasElement | null>(null); // 0–1200¢

  const baseFreq = useMemo(() => freqFromNoteName(baseName, baseOct), [baseName, baseOct]);
  const f2Raw = useMemo(() => baseFreq * ratioFromCents(sweepCents), [baseFreq, sweepCents]);
  const f2 = useMemo(() => {
    if (!snap12) return f2Raw;
    const semitone = Math.round(sweepCents / 100);
    return baseFreq * ratioFromCents(semitone * 100);
  }, [snap12, baseFreq, sweepCents, f2Raw]);

  const beatFreq = Math.abs(f2 - baseFreq);
  const ratio = f2 / baseFreq;

  // ---------------- Audio lifecycle ----------------
  useEffect(() => {
    if (!isPlaying) return;
    let ctx = audioRef.current;
    if (!ctx) { ctx = new (window.AudioContext || (window as any).webkitAudioContext)(); audioRef.current = ctx; }
    const t0 = ctx.currentTime;

    if (!gain1Ref.current) gain1Ref.current = ctx.createGain();
    if (!gain2Ref.current) gain2Ref.current = ctx.createGain();
    const g1 = gain1Ref.current!, g2 = gain2Ref.current!;
    g1.gain.setTargetAtTime(a1, t0, 0.01); g2.gain.setTargetAtTime(a2, t0, 0.01);

    if (!osc1Ref.current) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(baseFreq, t0);
      if (timbre === "harmonics") o.setPeriodicWave(createHarmonicPeriodicWave(ctx, partials)); else o.type = "sine";
      o.connect(g1).connect(ctx.destination); o.start(); osc1Ref.current = o;
    }
    if (!osc2Ref.current) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f2, t0);
      if (timbre === "harmonics") o.setPeriodicWave(createHarmonicPeriodicWave(ctx, partials)); else o.type = "sine";
      o.connect(g2).connect(ctx.destination); o.start(); osc2Ref.current = o;
    }

    osc1Ref.current!.frequency.setTargetAtTime(baseFreq, t0, 0.01);
    osc2Ref.current!.frequency.setTargetAtTime(f2, t0, 0.01);
    if (timbre === "harmonics") {
      const wave = createHarmonicPeriodicWave(ctx, partials);
      osc1Ref.current!.setPeriodicWave(wave);
      osc2Ref.current!.setPeriodicWave(wave);
    } else { osc1Ref.current!.type = "sine"; osc2Ref.current!.type = "sine"; }
  }, [isPlaying, baseFreq, f2, a1, a2, timbre, partials]);

  useEffect(() => {
    if (isPlaying) return;
    const o1 = osc1Ref.current, o2 = osc2Ref.current;
    if (o1) { try{o1.stop();}catch{} try{o1.disconnect();}catch{} }
    if (o2) { try{o2.stop();}catch{} try{o2.disconnect();}catch{} }
    osc1Ref.current = null; osc2Ref.current = null;
  }, [isPlaying]);

  // ---------------- Envelope canvas ----------------
  useEffect(() => {
    const canvas = envCanvasRef.current; if (!canvas) return; const ctx = canvas.getContext("2d"); if (!ctx) return;
    function draw() {
      const w = canvas.width, h = canvas.height; ctx.clearRect(0,0,w,h);
      ctx.lineWidth = 1; ctx.strokeStyle = "#d1d5db"; ctx.beginPath(); ctx.moveTo(0,h-20); ctx.lineTo(w,h-20); ctx.stroke();
      if (snap12) { ctx.strokeStyle = "#e5e7eb"; for (let i=0;i<=Math.floor(spanCents/100);i++){ const x=(i*100/spanCents)*w; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); } }
      const deltaF = beatFreq; const beatsToShow = 5; const T = deltaF>0 ? Math.min(beatsToShow/deltaF, 2.0) : 2.0; const samples = Math.max(200, Math.floor(w));
      ctx.lineWidth = 2; ctx.strokeStyle = "#2563eb"; ctx.beginPath();
      for (let i=0;i<=samples;i++){
        const t = (i/samples)*T; const env = Math.sqrt(a1*a1 + a2*a2 + 2*a1*a2*Math.cos(2*Math.PI*deltaF*t));
        const y = h - 20 - (env / (a1 + a2 || 1)) * (h - 30); const x = (i/samples)*w; if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      }
      ctx.stroke();
      ctx.fillStyle = "#374151"; ctx.font = "12px ui-sans-serif, system-ui";
      const info = `Δf=${deltaF.toFixed(2)} Hz  |  ratio=${ratio.toFixed(4)}  |  cents=${centsBetween(baseFreq,f2).toFixed(1)}`;
      ctx.fillText(info, 8, 14);
      envRafRef.current = requestAnimationFrame(draw);
    }
    draw();
    return () => { if (envRafRef.current) cancelAnimationFrame(envRafRef.current); };
  }, [beatFreq, a1, a2, baseFreq, f2, snap12, spanCents]);

  // ---------------- Span-dependent dissonance canvas ----------------
  useEffect(() => {
    const canvas = disCanvasRef.current; if (!canvas) return; const ctx = canvas.getContext("2d"); if (!ctx) return; let raf: number | null = null;
    const draw = () => {
      const w = canvas.width, h = canvas.height; ctx.clearRect(0,0,w,h);
      ctx.strokeStyle = "#e5e7eb"; ctx.lineWidth = 1; for (let i=0;i<=Math.floor(spanCents/100);i++){ const x=(i*100/spanCents)*w; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
      const samples = Math.max(480, Math.floor(w)); const vals = new Float64Array(samples); let vmin=Infinity, vmax=-Infinity; const nPartials = timbre==="harmonics"? Math.max(4,partials):1;
      for (let i=0;i<samples;i++){ const c=(i/(samples-1))*spanCents; const f2c=baseFreq*ratioFromCents(c); const D=dissonanceTwoTones(baseFreq,f2c,nPartials,1.0); vals[i]=D; if(D<vmin)vmin=D; if(D>vmax)vmax=D; }
      const norm = (v:number)=> (vmax>vmin? (v-vmin)/(vmax-vmin):0);
      ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2; ctx.beginPath();
      for (let i=0;i<samples;i++){ const x=(i/(samples-1))*w; const y=(h-20)-norm(vals[i])*(h-30); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);} ctx.stroke();
      const curCents = Math.min(Math.max(centsBetween(baseFreq,f2),0), spanCents); const Dcur = dissonanceTwoTones(baseFreq,f2,nPartials,1.0); const ydot=(h-20)-norm(Dcur)*(h-30); const xdot=(curCents/spanCents)*w;
      ctx.fillStyle = "#111827"; ctx.beginPath(); ctx.arc(xdot, ydot, 5, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = "#374151"; ctx.font = "12px ui-sans-serif, system-ui"; ctx.fillText("Sensory dissonance (normalized)", 8, 14); ctx.fillText(`0¢`,6,h-6); ctx.fillText(`${spanCents}¢`, w-38, h-6);
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { if (raf) cancelAnimationFrame(raf); };
  }, [baseFreq, f2, spanCents, timbre, partials]);

  // ---------------- Full-octave dissonance canvas (0–1200¢) ----------------
  useEffect(() => {
    const canvas = fullDisCanvasRef.current; if (!canvas) return; const ctx = canvas.getContext("2d"); if (!ctx) return;
    const w = canvas.width, h = canvas.height; ctx.clearRect(0,0,w,h);
    ctx.strokeStyle = "#eef2ff"; ctx.lineWidth = 1; for (let i=0;i<=12;i++){ const x=(i/12)*w; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
    const samples = Math.max(720, Math.floor(w)); const vals = new Float64Array(samples); let vmin=Infinity, vmax=-Infinity; const nPartials = timbre==="harmonics"? Math.max(4,partials):1;
    for (let i=0;i<samples;i++){ const c=(i/(samples-1))*1200; const f2c=baseFreq*ratioFromCents(c); const D=dissonanceTwoTones(baseFreq,f2c,nPartials,1.0); vals[i]=D; if(D<vmin)vmin=D; if(D>vmax)vmax=D; }
    const norm = (v:number)=> (vmax>vmin? (v-vmin)/(vmax-vmin):0);
    ctx.strokeStyle = "#10b981"; ctx.lineWidth = 2; ctx.beginPath(); for (let i=0;i<samples;i++){ const x=(i/(samples-1))*w; const y=(h-20)-norm(vals[i])*(h-30); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);} ctx.stroke();
    const markers: Record<string, number> = { "Unison":0, "m2 16:15":1200*Math.log2(16/15), "M2 9:8":1200*Math.log2(9/8), "m3 6:5":1200*Math.log2(6/5), "M3 5:4":1200*Math.log2(5/4), "P4 4:3":1200*Math.log2(4/3), "TT ~600":600, "P5 3:2":1200*Math.log2(3/2), "m6 8:5":1200*Math.log2(8/5), "M6 5:3":1200*Math.log2(5/3), "m7 16:9":1200*Math.log2(16/9), "M7 15:8":1200*Math.log2(15/8), "Octave":1200 };
    ctx.strokeStyle = "#9ca3af"; ctx.fillStyle = "#6b7280"; ctx.font = "11px ui-sans-serif, system-ui";
    for (const [name,c] of Object.entries(markers)) { if (c<0||c>1200) continue; const x=(c/1200)*w; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); ctx.fillText(name, Math.min(x+3, w-70), 14);}    
    const curCents = Math.min(Math.max(centsBetween(baseFreq,f2),0),1200); const Dcur = dissonanceTwoTones(baseFreq, baseFreq*ratioFromCents(curCents), nPartials, 1.0); const ydot=(h-20)-norm(Dcur)*(h-30); const xdot=(curCents/1200)*w;
    ctx.fillStyle = "#111827"; ctx.beginPath(); ctx.arc(xdot, ydot, 5, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = "#374151"; ctx.font = "12px ui-sans-serif, system-ui"; ctx.fillText("Full-octave sensory dissonance (normalized)", 8, 14); ctx.fillText("0¢",6,h-6); ctx.fillText("1200¢", w-44, h-6);
  }, [baseFreq, f2, timbre, partials]);

  // ---------------- UI ----------------
  const baseFreqLabel = `${baseName}${baseOct} (${baseFreq.toFixed(2)} Hz)`; const f2Label = `${f2.toFixed(2)} Hz`;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      {/* Header */}
      <div className="bg-white/90 backdrop-blur-sm border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-8 py-8">
          <div className="text-center">
            <h1 className="text-4xl sm:text-5xl font-bold bg-gradient-to-r from-indigo-600 via-purple-600 to-blue-600 bg-clip-text text-transparent mb-4">
              Consonance Lab
            </h1>
            <p className="text-lg sm:text-xl text-gray-600 max-w-3xl mx-auto leading-relaxed">
              Explore beat frequencies and the physics of musical harmony through interactive audio visualization
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-8 py-12 space-y-12">
        {/* Main Controls */}
        <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
          <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-8 mb-8">
            <div className="flex items-center gap-6">
              <button 
                className={`${isPlaying ? "bg-red-500 hover:bg-red-600" : "bg-emerald-500 hover:bg-emerald-600"} 
                  text-white font-semibold px-10 py-4 rounded-2xl shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 transition-all duration-200 flex items-center gap-3 text-lg`}
                onClick={async()=>{
                  if (!isPlaying) { 
                    if (!audioRef.current) audioRef.current = new (window.AudioContext || (window as any).webkitAudioContext)(); 
                    if (audioRef.current.state==="suspended") await audioRef.current.resume(); 
                    setIsPlaying(true);
                  } else { 
                    setIsPlaying(false);
                  } 
                }}
              >
                <div className={`w-4 h-4 rounded-full ${isPlaying ? 'bg-white' : 'bg-white'}`}></div>
                {isPlaying ? "Stop Audio" : "Start Audio"}
              </button>
            </div>

            <div className="flex flex-col lg:flex-row items-start lg:items-center gap-6">
              <div className="flex items-center gap-4 bg-gray-50 rounded-2xl px-6 py-4">
                <label className="text-sm font-semibold text-gray-700">Base Note</label>
                <select 
                  className="bg-white border border-gray-300 rounded-xl px-4 py-2 text-sm font-medium focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all duration-200" 
                  value={baseName} 
                  onChange={e=>setBaseName(e.target.value as NoteName)}
                >
                  {NOTES_12TET.map(n=> <option key={n} value={n}>{n}</option>)}
                </select>
                <select 
                  className="bg-white border border-gray-300 rounded-xl px-4 py-2 text-sm font-medium focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all duration-200" 
                  value={baseOct} 
                  onChange={e=>setBaseOct(parseInt(e.target.value))}
                >
                  {[2,3,4,5,6].map(o=> <option key={o} value={o}>{o}</option>)}
                </select>
                <div className="text-sm font-bold text-indigo-600 ml-3">{baseFreqLabel}</div>
              </div>

              <div className="flex items-center gap-4 bg-gray-50 rounded-2xl px-6 py-4">
                <label className="text-sm font-semibold">Timbre</label>
                <select 
                  className="bg-white border border-gray-300 rounded-xl px-4 py-2 text-sm font-medium focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all duration-200" 
                  value={timbre} 
                  onChange={e=>setTimbre(e.target.value as any)}
                >
                  <option value="sine">Pure Sine</option>
                  <option value="harmonics">Harmonics (1/n)</option>
                </select>
                {timbre === "harmonics" && (
                  <div className="flex items-center gap-3">
                    <label className="text-sm font-semibold">Partials</label>
                    <input 
                      type="range" 
                      min={3} 
                      max={32} 
                      value={partials} 
                      onChange={e=>setPartials(parseInt(e.target.value))} 
                      className="w-20"
                    />
                    <span className="text-sm font-mono text-gray-600 w-8 text-center">{partials}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Frequency Display */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl p-6 border border-blue-200">
              <div className="text-sm font-semibold text-blue-700 mb-3">Base Frequency</div>
              <div className="text-3xl font-bold text-blue-900 mb-2">{baseFreq.toFixed(2)} Hz</div>
              <div className="text-lg text-blue-600 font-medium">{baseName}{baseOct}</div>
            </div>
            
            <div className="bg-gradient-to-r from-emerald-50 to-green-50 rounded-2xl p-6 border border-emerald-200">
              <div className="text-sm font-semibold text-emerald-700 mb-3">Swept Frequency</div>
              <div className="text-3xl font-bold text-emerald-900 mb-2">{f2.toFixed(2)} Hz</div>
              <div className="text-lg text-emerald-600 font-medium">{centsBetween(baseFreq, f2).toFixed(1)}¢</div>
            </div>
            
            <div className="bg-gradient-to-r from-purple-50 to-pink-50 rounded-2xl p-6 border border-purple-200">
              <div className="text-sm font-semibold text-purple-700 mb-3">Beat Frequency</div>
              <div className="text-3xl font-bold text-purple-900 mb-2">{beatFreq.toFixed(3)} Hz</div>
              <div className="text-lg text-purple-600 font-medium">Ratio: {ratio.toFixed(5)}</div>
            </div>
          </div>

          {/* Sweep Controls */}
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <h3 className="text-xl font-bold text-gray-800">Frequency Sweep</h3>
              <div className="text-lg text-gray-600 font-medium">
                f₂ = {f2Label}
                {snap12 && (
                  <span className="ml-2 text-indigo-600 font-semibold">
                    ({getNoteNameFromFreq(f2)})
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-6">
                <input 
                  type="range" 
                  min={0} 
                  max={spanCents} 
                  step={1} 
                  value={Math.min(Math.max(sweepCents,0),spanCents)} 
                  onChange={e=>setSweepCents(parseFloat(e.target.value))} 
                  className="flex-1"
                />
                <div className="text-2xl font-mono text-indigo-600 min-w-[100px] text-center font-bold">
                  {centsBetween(baseFreq, f2).toFixed(1)}¢
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6">
                <label className="flex items-center gap-3 text-base font-semibold">
                  <input 
                    type="checkbox" 
                    checked={snap12} 
                    onChange={e=>setSnap12(e.target.checked)}
                    className="w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  Snap to 12-TET
                </label>
                
                <div className="flex items-center gap-3">
                  <label className="text-base font-semibold">Span (cents)</label>
                  <input 
                    type="number" 
                    className="bg-white border border-gray-300 rounded-xl px-4 py-2 w-28 text-base focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all duration-200" 
                    value={spanCents} 
                    onChange={e=>setSpanCents(Math.max(1, Math.min(4800, parseInt(e.target.value)||1200)))}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Visualizations */}
        <div className="space-y-12">
          {/* Span Dissonance - Full Width */}
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
            <h3 className="text-2xl font-bold text-gray-800 mb-6">Span Dissonance</h3>
            <div className="bg-gray-50 rounded-2xl p-6 mb-4">
              <canvas ref={disCanvasRef} width={800} height={300} className="w-full h-auto rounded-xl"/>
            </div>
            <div className="text-base text-gray-600">
              Normalized dissonance across the current span. Dot indicates current swept frequency.
            </div>
          </div>

          {/* Amplitude Envelope - Collapsible */}
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold text-gray-800">Amplitude Envelope</h3>
              <button 
                onClick={() => setShowEnvelope(!showEnvelope)}
                className="text-indigo-600 hover:text-indigo-700 font-medium flex items-center gap-2"
              >
                {showEnvelope ? 'Hide' : 'Show'} Chart
                <svg className={`w-5 h-5 transition-transform ${showEnvelope ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
            {showEnvelope && (
              <>
                <div className="bg-gray-50 rounded-2xl p-6 mb-4">
                  <canvas ref={envCanvasRef} width={700} height={200} className="w-full h-auto rounded-xl"/>
                </div>
                <div className="flex flex-col sm:flex-row justify-between text-base text-gray-600 gap-4">
                  <div>Envelope preview showing beat patterns. Faster ripples = higher beat frequency.</div>
                  <div>Time scale adapts to show ~5 beats.</div>
                </div>
              </>
            )}
          </div>

          {/* Full Octave Map - Collapsible */}
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold text-gray-800">Full Octave Map</h3>
              <button 
                onClick={() => setShowOctaveMap(!showOctaveMap)}
                className="text-indigo-600 hover:text-indigo-700 font-medium flex items-center gap-2"
              >
                {showOctaveMap ? 'Hide' : 'Show'} Chart
                <svg className={`w-5 h-5 transition-transform ${showOctaveMap ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
            {showOctaveMap && (
              <>
                <div className="bg-gray-50 rounded-2xl p-6 mb-4">
                  <canvas ref={fullDisCanvasRef} width={800} height={300} className="w-full h-auto rounded-xl"/>
                </div>
                <div className="text-base text-gray-600">
                  Complete 0-1200¢ dissonance map with classic interval markers.
                </div>
              </>
            )}
          </div>
        </div>

        {/* Control Panels */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-gray-800 mb-6">Amplitude Controls</h3>
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex justify-between text-base">
                  <label className="font-semibold text-gray-700">A₁ (Base)</label>
                  <span className="font-mono text-indigo-600 text-lg font-bold">{a1.toFixed(2)}</span>
                </div>
                <input 
                  type="range" 
                  min={0} 
                  max={1} 
                  step={0.01} 
                  value={a1} 
                  onChange={e=>setA1(parseFloat(e.target.value))} 
                  className="w-full"
                />
              </div>
              
              <div className="space-y-3">
                <div className="flex justify-between text-base">
                  <label className="font-semibold text-gray-700">A₂ (Swept)</label>
                  <span className="font-mono text-emerald-600 text-lg font-bold">{a2.toFixed(2)}</span>
                </div>
                <input 
                  type="range" 
                  min={0} 
                  max={1} 
                  step={0.01} 
                  value={a2} 
                  onChange={e=>setA2(parseFloat(e.target.value))} 
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-gray-800 mb-6">Quick Interval Jumps</h3>
            <div className="grid grid-cols-4 gap-3 mb-4">
              {[0,100,200,300,400,500,600,700,800,900,1000,1100,1200].map(c => (
                <button 
                  key={c} 
                  className="px-4 py-3 text-sm font-semibold rounded-xl border border-gray-300 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 transition-all duration-200" 
                  onClick={()=>setSweepCents(Math.min(c, spanCents))}
                >
                  {c}¢
                </button>
              ))}
            </div>
            <div className="text-sm text-gray-500">
              0¢ = unison, 700¢ ≈ perfect fifth, 1200¢ = octave
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="text-center text-base text-gray-500 py-8">
          <div className="space-y-3">
            <div>
              <strong>Envelope:</strong> E(t)=√(A₁² + A₂² + 2A₁A₂ cos(2πΔf t)); Δf=|f₂−f₁|
            </div>
            <div>
              <strong>Dissonance:</strong> Sethares-style roughness model with 1/n partial rolloff
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
