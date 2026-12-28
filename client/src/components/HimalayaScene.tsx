import { useEffect, useRef } from 'react';
import fieldUrl from '@/assets/hero/field.webp';
import hillUrl from '@/assets/hero/hill.webp';
import noiseUrl from '@/assets/hero/noise.webp';
import posterUrl from '@/assets/hero/poster.webp';
import rangeUrl from '@/assets/hero/range.webp';
import { cn } from '@/lib/utils';

/**
 * Photographic landscape behind the sign-in heading, drawn in one WebGL pass.
 * Real photos, cut into layers: the Annapurna range at golden hour (Bijay Kumal) and a mustard field (Shariful Islam).
 * Both are CC0, from the WordPress Photo Directory. See assets/hero/CREDITS.md.
 */
const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 R;uniform float T,I;uniform vec2 P;uniform float S;
uniform sampler2D range,hill,field,noise;
out vec4 o;
float n(vec2 u){return texture(noise,u).r;} float w(vec2 u){return texture(noise,u).g;} float b(vec2 u){return texture(noise,u).b;}
// Samples a photo layer placed at p0 (top left) with size s, both in units of the panel height.
vec4 put(sampler2D t,vec2 q,vec2 p0,vec2 s){vec2 u=(q-p0)/s;vec2 e=smoothstep(vec2(-.001),vec2(.001),u)*smoothstep(vec2(1.001),vec2(.999),u);vec4 c=texture(t,vec2(clamp(u.x,.001,.999),clamp(u.y,.001,.999)));c.a*=e.y;return c;}
void main(){
  vec2 uv=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)/R;float a=R.x/R.y;vec2 q=vec2(uv.x*a,uv.y);
  float wide=smoothstep(1.15,1.7,a);                       // phones and tablets: a low, wide panel
  float peak=mix(.485+.03*(1.-smoothstep(.70,.86,a)),.315,wide),base=mix(.735,.64,wide);   // height of the summit, and of the field edge
  float z=1.-I;                                            // opening move: layers settle from slightly apart
  vec2 sun=vec2(a*.835,peak+mix(.045,.09,wide)+P.y*.004+z*.03);
  float rs=length((q-sun)*vec2(1.,1.12));float br=.5+.5*sin(T*.55);

  // Sky: brand navy overhead, warming towards the sun
  float h=clamp((uv.y-peak*.30)/(base-peak*.30),0.,1.);
  vec3 c=mix(vec3(.047,.118,.259),vec3(.150,.262,.440),smoothstep(0.,.42,h));
  c=mix(c,vec3(.43,.53,.64),smoothstep(.30,.74,h));c=mix(c,vec3(.93,.70,.50),smoothstep(.40,1.,h)*.80);
  float side=exp(-pow((q.x-sun.x)/(a*.62),2.));
  c=mix(c,vec3(.98,.70,.40),side*smoothstep(.20,.80,h)*.42);
  c+=vec3(1.,.62,.26)*exp(-rs*5.2)*(.34+.05*br);

  // Clouds: two drifting sheets, lit on the side that faces the sun
  vec2 k=vec2(q.x*.34+T*.0021,uv.y*1.25);float band=smoothstep(peak*.42,peak*.86,uv.y)*(1.-smoothstep(base-.10,base,uv.y));
  float d=n(k)*.62+w(k*2.3+vec2(T*.0012,.31))*.30+w(k*5.1-vec2(T*.0009,.1))*.14;
  vec2 l=normalize(sun-q)*.020;float dl=n(k+l*vec2(.34,1.25)*1.8)*.62+w(k*2.3+l+vec2(T*.0012,.31))*.30+.07;
  float cov=smoothstep(.53,.74,d)*band;float lit=clamp(.55+(d-dl)*3.6,0.,1.);
  vec3 cc=mix(vec3(.36,.42,.54),vec3(1.,.83,.66),lit*(.45+.55*side));c=mix(c,cc,cov*.62);
  k=vec2(q.x*.21+T*.0011+.4,uv.y*2.9);float ci=smoothstep(.50,.80,w(k)*.6+n(k*1.7)*.4)*smoothstep(peak*.30,peak*.70,uv.y)*(1.-smoothstep(peak,base,uv.y));c=mix(c,vec3(.93,.84,.80),ci*.26);

  // Keep the sky deep behind the heading so the words stay easy to read
  c=mix(c,vec3(.075,.145,.285),(1.-smoothstep(a*.42,a*.86,q.x))*smoothstep(.10,.30,uv.y)*(1.-smoothstep(peak-.01,peak+.13,uv.y))*.62);

  // Sun disc behind a thin veil of cloud
  float disc=smoothstep(.0365,.0325,rs);c=mix(c,vec3(1.,.93,.74),disc*(1.-cov*.45));
  c+=vec3(1.,.74,.38)*exp(-max(rs-.033,0.)*20.)*(.50+.10*br);

  // Snow range
  float rw=max(1.18,a*1.12);vec2 rs2=vec2(rw,rw*640./1900.);
  vec2 rp=vec2((a-rw)*mix(.40,.5,wide)+P.x*.006,peak-rs2.y*.105+S*.045+z*.030+P.y*.003);
  vec4 m=put(range,q,rp,rs2);vec2 mu=(q-rp)/rs2;
  float sh=smoothstep(.36,.66,n(vec2(mu.x*.55-T*.0034,mu.y*.38+.2)));vec3 mc=m.rgb*mix(.80,1.10,sh);  // cloud shadows crossing the snow
  float hz=smoothstep(.30,.92,mu.y);mc=mix(mc,vec3(.50,.545,.62),hz*.50);mc=mix(mc,vec3(.98,.76,.55),side*(.10+.12*hz));
  mc+=vec3(1.,.66,.30)*exp(-rs*6.5)*(.36+.05*br);c=mix(c,mc,m.a);

  // Valley mist, slowly rolling
  float my=(uv.y-(base-.105))/.105;float mist=exp(-my*my*1.5)*(.42+.75*n(vec2(q.x*.42+T*.0058,uv.y*.95+T*.0012)));
  vec3 mcol=mix(vec3(.64,.68,.74),vec3(.98,.80,.62),side*.75);c=mix(c,mcol,clamp(mist,0.,1.)*.62);

  // Forested foothill
  float hw=max(1.25,a*1.2);vec2 hs=vec2(hw,hw*.17);vec2 hp=vec2((a-hw)*.55+P.x*.012,base-hs.y*.60+S*.022+z*.020+P.y*.005);
  vec4 g=put(hill,q,hp,hs);float hu=(q.y-hp.y)/hs.y;vec3 gc=mix(g.rgb*vec3(1.25,1.32,1.2)+vec3(.075,.105,.120),mcol,.24+.50*smoothstep(.05,.62,hu));c=mix(c,gc,g.a*.95);
  float m2=exp(-pow((uv.y-(base-.006))/.030,2.))*(.30+.9*n(vec2(q.x*.7-T*.0072,uv.y*1.4+.5)));c=mix(c,mcol*1.02,clamp(m2,0.,1.)*.55);

  // Mustard field: each plant leans with the gust passing over it, more towards the camera
  float fw=max(.98,a*1.06);vec2 fs=vec2(fw,fw*mix(.455,.47,wide));vec2 fp=vec2((a-fw)*.5+P.x*.026,base-fs.y*.085-S*.030+z*(-.0)+P.y*.010);
  float s0=max(1.,(1.012-fp.y)/fs.y);if(s0>1.){fs*=s0;fp.x=(a-fs.x)*.5+P.x*.026;}
  vec2 fu=(q-fp)/fs;float near=smoothstep(.06,1.,fu.y);
  float gust=b(vec2(fu.x*.55-T*.030,fu.y*.50+T*.006));float g2=smoothstep(.34,.72,gust);
  float amp=mix(.0007,.0062,near)*(.35+1.15*g2);float ph=n(fu*vec2(1.7,1.3))*9.;
  vec2 sway=vec2(sin(T*1.35+ph+fu.x*7.)+.45*sin(T*2.6+ph*1.7-fu.y*13.)+.7*(g2-.4),.28*sin(T*1.7+ph*1.3))*amp;
  vec4 fl=put(field,q+sway*fs.x,fp,fs);vec3 fc=fl.rgb;
  fc*=.93+.17*g2;fc=mix(fc,fc*vec3(1.16,1.02,.78)+vec3(.045,.022,0.),side*(1.-near)*.75);                  // wind brightening, low sun raking the far rows
  fc=mix(fc,mcol,(1.-smoothstep(.085,.27,fu.y))*.40);fc*=mix(1.,.80,smoothstep(.72,1.05,uv.y));c=mix(c,fc,fl.a);

  // Pollen and dust caught in the light
  for(int i=0;i<2;i++){float f=float(i);vec2 gsz=q*(9.+f*7.)+vec2(-T*(.10+f*.05),T*.045+f*3.);vec2 id=floor(gsz),r=fract(gsz)-.5;vec4 rn=fract(sin(vec4(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3)),dot(id,vec2(419.2,371.9)),dot(id,vec2(85.7,97.3))))*43758.5453);
    float dd=length(r-(rn.xy-.5)*.7-.07*vec2(sin(T*.6+rn.z*6.),cos(T*.5+rn.w*6.)));float on=step(.80,rn.z)*(.55+.45*sin(T*(.5+rn.w)+rn.x*6.));c+=vec3(1.,.85,.52)*smoothstep(.040-.010*f,0.,dd)*on*.50*smoothstep(peak+.03,base,uv.y)*(.35+.65*side);}

  c=mix(c,vec3(.047,.118,.259),smoothstep(.0,.9,length((uv-vec2(.55,.62))*vec2(.95,.62)))*.10);
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+fract(T))*43758.5)-.5)*.014;                       // fine grain hides banding
  o=vec4(c,1.);
}`;

function compile(gl: WebGL2RenderingContext) {
  const p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'shader'); return p;
}
async function texture(gl: WebGL2RenderingContext, unit: number, url: string, repeat: boolean) {
  const img = new Image(); img.src = url; await img.decode(); if (gl.isContextLost()) return;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
}

export function HimalayaScene({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!; const gl = el.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) return;
    let alive = true; let raf = 0; let seen = true; let first = 0; let last = 0; let clock = 0; let slow = 0; let quality = 1; let gaveUp = false; const aim = { x: 0, y: 0 }; const at = { x: 0, y: 0, s: 0 };
    const still = matchMedia('(prefers-reduced-motion: reduce)'); let u: Record<string, WebGLUniformLocation | null> = {};
    const size = () => { const r = el.getBoundingClientRect(); const d = Math.min(devicePixelRatio || 1, 1.6) * quality; const w = Math.max(1, Math.round(r.width * d)); const h = Math.max(1, Math.round(r.height * d)); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; gl.viewport(0, 0, w, h); } };
    const draw = (open: number) => { gl.uniform2f(u.R, el.width, el.height); gl.uniform1f(u.T, clock); gl.uniform1f(u.I, open); gl.uniform2f(u.P, at.x, at.y); gl.uniform1f(u.S, at.s); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const frame = (t: number) => {
      raf = 0; if (!alive) return; if (!first) { first = last = t; } const dt = t - last;
      if (dt >= 30 || dt === 0) { // about 30 frames a second is enough for wind and cloud, and halves the work
        last = t; clock += Math.min(dt, 100) / 1000; if (t - first > 1500 && quality > 0.5) { slow = dt > 55 ? slow + 1 : Math.max(0, slow - 1); if (slow > 20) { quality *= 0.75; slow = 0; size(); } }
        else if (quality <= 0.5 && dt > 55 && ++slow > 40) { quality = 1; gaveUp = true; size(); draw(1); return; } // no usable graphics chip: hold a sharp still instead of burning the processor
        const e = 1 - Math.exp(-Math.min(dt, 100) / 260); at.x += (aim.x - at.x) * e; at.y += (aim.y - at.y) * e; const r = el.getBoundingClientRect(); at.s += (Math.min(1, Math.max(0, -r.top / Math.max(1, r.height))) - at.s) * e;
        const p = Math.min(1, (t - first) / 2600); draw(1 - (1 - p) ** 3);
      }
      run();
    };
    const run = () => { if (alive && !gaveUp && !raf && seen && !document.hidden && !still.matches) raf = requestAnimationFrame(frame); };
    const restart = () => { last = performance.now(); if (still.matches || gaveUp) { cancelAnimationFrame(raf); raf = 0; at.x = at.y = at.s = 0; draw(1); } else run(); };
    const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; aim.x = -(e.clientX / innerWidth - 0.5) * 2; aim.y = -(e.clientY / innerHeight - 0.5) * 2; };
    const ro = new ResizeObserver(() => { size(); if (u.R) draw(first ? Math.min(1, 1 - (1 - Math.min(1, (last - first) / 2600)) ** 3) : 1); }); const io = new IntersectionObserver(([x]) => { seen = x.isIntersecting; if (u.R && seen) restart(); });
    const lost = (e: Event) => { e.preventDefault(); alive = false; cancelAnimationFrame(raf); el.style.opacity = '0'; };
    void (async () => {
      try {
        const p = compile(gl); gl.useProgram(p); await Promise.all([[rangeUrl, 0], [hillUrl, 0], [fieldUrl, 0], [noiseUrl, 1]].map(([s, r], i) => texture(gl, i, s as string, !!r))); if (!alive) return;
        u = Object.fromEntries(['R', 'T', 'I', 'P', 'S'].map((k) => [k, gl.getUniformLocation(p, k)])); ['range', 'hill', 'field', 'noise'].forEach((k, i) => gl.uniform1i(gl.getUniformLocation(p, k), i));
        size(); draw(still.matches ? 1 : 0); el.style.opacity = '1'; ro.observe(el); io.observe(el); restart();
      } catch (e) { console.warn('Animated landscape is unavailable, showing the still picture.', e); }
    })();
    addEventListener('pointermove', move, { passive: true }); document.addEventListener('visibilitychange', restart2); still.addEventListener('change', restart2); el.addEventListener('webglcontextlost', lost);
    function restart2() { if (u.R) restart(); }
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', move); document.removeEventListener('visibilitychange', restart2); still.removeEventListener('change', restart2); el.removeEventListener('webglcontextlost', lost); setTimeout(() => { if (!el.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext(); }); };
  }, []);
  return <div className={cn('overflow-hidden bg-navy', className)} aria-hidden="true"><img src={posterUrl} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover object-[50%_58%] lg:object-bottom" /><canvas ref={ref} className="absolute inset-0 h-full w-full opacity-0 transition-opacity duration-700" /></div>;
}
