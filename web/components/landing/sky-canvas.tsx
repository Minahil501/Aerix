"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

// A 3D sky in one fragment shader: two layers of clouds on planes above the camera, seen in
// perspective and flying towards the viewer, lit by a low golden sun. The mouse tilts the camera.
const VERTEX = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

// One cloud layer at height h: returns colour (rgb) and coverage (a).
vec4 clouds(vec3 ro, vec3 rd, vec3 sunDir, float h, float scale, float cover, float drift) {
  if (rd.y <= 0.0) return vec4(0.0);
  float t = (h - ro.y) / rd.y;
  vec2 q = (ro.xz + rd.xz * t) * scale + vec2(uTime * drift, 0.0);
  float d = fbm(q);
  float a = smoothstep(cover, cover + 0.28, d);
  // Light: density a little towards the sun is lower on the lit side.
  float d2 = fbm(q + sunDir.xz * 0.18);
  float lit = clamp(0.55 + (d - d2) * 3.5, 0.0, 1.0);
  float glow = pow(max(dot(rd, sunDir), 0.0), 6.0);
  vec3 shade = vec3(0.09, 0.13, 0.27);
  vec3 light = mix(vec3(0.95, 0.62, 0.45), vec3(1.0, 0.86, 0.62), glow);
  vec3 col = mix(shade, light, lit * (0.45 + 0.55 * glow) + 0.12);
  float fade = exp(-t * 0.035);
  return vec4(col, a * fade);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(uMouse.x * 0.6, 0.0, uTime * 0.9);
  vec3 rd = normalize(vec3(uv.x + uMouse.x * 0.12, uv.y + 0.3 + uMouse.y * 0.05, 1.15));
  vec3 sunDir = normalize(vec3(0.42, 0.07, 1.0));

  // Sky: deep night-blue overhead, warm amber haze at the horizon.
  float hgt = clamp(rd.y * 2.2, 0.0, 1.0);
  vec3 col = mix(vec3(0.98, 0.55, 0.32), vec3(0.20, 0.27, 0.52), smoothstep(0.0, 0.35, hgt));
  col = mix(col, vec3(0.04, 0.07, 0.16), smoothstep(0.3, 1.0, hgt));
  float s = max(dot(rd, sunDir), 0.0);
  col += vec3(1.0, 0.6, 0.3) * pow(s, 12.0) * 0.55;          // broad glow
  col += vec3(1.0, 0.5, 0.2) * pow(s, 300.0) * 0.6;

  vec4 high = clouds(ro, rd, sunDir, 9.0, 0.06, 0.52, 0.02);
  col = mix(col, high.rgb, high.a * 0.75);
  vec4 low = clouds(ro, rd, sunDir, 3.0, 0.16, 0.48, 0.05);
  col = mix(col, low.rgb, low.a);
  float disc = smoothstep(0.9982, 0.9992, s) * (1.0 - 0.6 * max(low.a, high.a));
  col = mix(col, vec3(1.8, 1.55, 1.1), disc);

  // Below the horizon: haze (the city silhouette covers most of it).
  if (rd.y < 0.0) col = mix(vec3(0.98, 0.55, 0.32), vec3(0.04, 0.06, 0.12), clamp(-rd.y * 6.0, 0.0, 1.0));

  // Vignette and a touch of grain to avoid banding.
  col *= 1.0 - 0.35 * dot(uv * 0.8, uv * 0.8);
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) * 0.02;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Full-bleed animated sky. Renders at reduced resolution (clouds are soft) and pauses off-screen. */
export function SkyCanvas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let stop = () => {};
    let cancelled = false;
    // Start only once the page is idle, so the sky never delays the text or the first interaction.
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => {
      if (!cancelled) stop = startSky(canvas);
    }, { timeout: 2500 });
    return () => {
      cancelled = true;
      cancelIdle(handle);
      stop();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("opacity-0 transition-opacity duration-1000 data-[ready=true]:opacity-100", className)}
    />
  );
}

/** Sets up WebGL and the render loop; returns a cleanup function. */
function startSky(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl || gl.isContextLost()) return () => {}; // the CSS gradient behind the canvas stays visible

  const shader = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(prog);
  // Compile in the background where supported, instead of blocking the main thread on the result.
  const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;

  let raf = 0;
  let ready = false;
  let uRes: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uMouse: WebGLUniformLocation | null = null;
  const setup = () => {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    uRes = gl.getUniformLocation(prog, "uRes");
    uTime = gl.getUniformLocation(prog, "uTime");
    uMouse = gl.getUniformLocation(prog, "uMouse");
    return true;
  };

  const scale = Math.min(window.devicePixelRatio || 1, 1) * 0.55;
  const resize = () => {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  const target = { x: 0, y: 0 };
  const mouse = { x: 0, y: 0 };
  const onMove = (e: PointerEvent) => {
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = -((e.clientY / window.innerHeight) * 2 - 1);
  };
  window.addEventListener("pointermove", onMove, { passive: true });

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let visible = true;
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
  io.observe(canvas);

  const start = performance.now();
  let last = 0;
  const frame = (now: number) => {
    raf = still ? 0 : requestAnimationFrame(frame);
    if (!ready) {
      if (parallel && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) {
        if (still) raf = requestAnimationFrame(frame);
        return;
      }
      ready = setup();
      if (!ready) return cancelAnimationFrame(raf);
    }
    if (!visible || now - last < 33) return; // about 30 frames a second is plenty for drifting clouds
    last = now;
    mouse.x += (target.x - mouse.x) * 0.08;
    mouse.y += (target.y - mouse.y) * 0.08;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, still ? 12 : (now - start) / 1000);
    gl.uniform2f(uMouse, mouse.x, mouse.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.dataset.ready = "true";
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    window.removeEventListener("pointermove", onMove);
  };
}
