/**
 * The globe on the Overview and the Maps page: raw WebGL 2, one textured sphere
 * with vector coastlines on top. Bands are coloured per pixel from the grid, so
 * their edges stay sharp at any size.
 *
 * The Overview shows its map in bands, with relief and highlights (setGrid).
 * The Maps page shows one in its published colours and can zoom within the
 * globe's circle (setMap).
 */
import { GRID_HEIGHT, GRID_WIDTH, LAND_COLOR, SCALE_CENTRE, type ClimateMapGrid, type MapReading } from "./climateMapGrid";
import { BAND_COLORS, BAND_EDGES } from "./mapScale";
import { clamp } from "./geometry";

export type GlobeRegion = "arctic" | "northern" | "southern" | "antarctic" | "northAtlantic" | "nino34";

const RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;
/** How far the strongest anomalies stand out from the sphere, as a share of its radius. */
const RELIEF = 0.035;
const START = { lon: -100 * RAD, lat: 28 * RAD };
const MAX_LAT = 86 * RAD;
export const MAX_ZOOM = 4;
/** A touch that moves less than this is a tap, and keeps the value it shows. */
const TAP_PX = 6;
/** south, north, centre longitude, half-width in longitude, then where to look. */
const REGIONS: Record<GlobeRegion, { box: [number, number, number, number]; look: [number, number] }> = {
  arctic: { box: [66.5, 90, 0, 180], look: [-60, 78] },
  northern: { box: [0, 90, 0, 180], look: [-70, 38] },
  southern: { box: [-90, 0, 0, 180], look: [-110, -38] },
  antarctic: { box: [-90, -66.5, 0, 180], look: [-60, -80] },
  northAtlantic: { box: [0, 60, -40, 40], look: [-40, 32] },
  nino34: { box: [-5, 5, -145, 25], look: [-145, 4] },
};

/** The Maps page opens on the North Atlantic. */
const MAPS_START = { lon: REGIONS.northAtlantic.look[0] * RAD, lat: REGIONS.northAtlantic.look[1] * RAD };

const wrap = (angle: number) => ((((angle + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI) - Math.PI;

const common = (relief: number) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D grid;uniform vec2 res,ctr;uniform float R,rim,lon0,lat0;
const float PI=3.14159265,relief=${relief.toFixed(4)};
vec2 cell(sampler2D map,vec2 ll){ // bicubic B-spline: bar position, land share
  vec2 s=vec2(${GRID_WIDTH}.,${GRID_HEIGHT}.),p=vec2(ll.x/(2.*PI)+.5,.5-ll.y/PI)*s-.5,f=fract(p);p-=f;
  vec2 f2=f*f,f3=f2*f,w0=(1.-3.*f+3.*f2-f3)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3,g0=w0+w1,g1=w2+w3,a=(p-.5+w1/g0)/s,b=(p+1.5+w3/g1)/s;
  return mix(mix(texture(map,b).rg,texture(map,vec2(a.x,b.y)).rg,g0.x),mix(texture(map,vec2(b.x,a.y)).rg,texture(map,a).rg,g0.x),g0.y);
}
float hgt(vec2 ll){if(relief==0.)return 0.;vec2 c=cell(grid,ll);float v=(c.x-${SCALE_CENTRE}.)/14.;return (1.-c.y)*(v>0.?pow(v,.85):-.35*pow(-v,.85));}
vec3 pitch(vec3 p){float c=cos(lat0),s=sin(lat0);return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c);}
vec3 pos(float l,float la,float up){
  float r=1.+up+relief*hgt(vec2(l+lon0,la));return pitch(vec3(cos(la)*sin(l),sin(la),cos(la)*cos(l))*r);
}
float inside(vec2 at){return 1.-smoothstep(rim-.5,rim+.5,length(at-vec2(ctr.x,res.y-ctr.y)));}
vec4 clip(vec3 p){vec2 q=(ctr+vec2(p.x,-p.y)*R)/res*2.-1.;return vec4(q.x,-q.y,-p.z*.4,1.);}
`;
const surfaceVertex = (relief: number) => `${common(relief)}layout(location=0)in vec2 a;out vec2 ll;void main(){ll=a;gl_Position=clip(pos(a.x,a.y,0.));}`;
const LINES = `const vec3 INK=vec3(.09,.082,.227);
float rule(float x){float d=abs(fract(x-.5)-.5)/fwidth(x);return 1.-smoothstep(.4,1.3,d);}
`;
const BANDS_FRAGMENT = `${common(RELIEF)}in vec2 ll;out vec4 o;
uniform vec3 C[19];uniform float B[18];uniform float band,bandA,regA;uniform vec4 reg;uniform vec3 mute,soil;
${LINES}void main(){
  float la=ll.y,lo=ll.x+lon0;vec2 q=cell(grid,vec2(lo,la));float v=q.x,fw=max(fwidth(v),1e-4)*.7;vec3 c=C[0];
  for(int i=0;i<18;i++)c=mix(c,C[i+1],smoothstep(B[i]-fw,B[i]+fw,v));
  int bi=int(band+.5);
  if(bandA>0.){float a=bi==0?1.:smoothstep(B[max(bi-1,0)]-fw,B[max(bi-1,0)]+fw,v),b=bi==18?0.:smoothstep(B[min(bi,17)]-fw,B[min(bi,17)]+fw,v);c=mix(c,mix(mute,c,a*(1.-b)),bandA*.92);}
  float lw=max(fwidth(q.y),1e-4)*.7;c=mix(c,soil,smoothstep(.5-lw,.5+lw,q.y));
  float dl=abs(mod(lo-reg.z+PI,2.*PI)-PI),d=min(min(la-reg.x,reg.y-la),reg.w>3.?9.:(reg.w-dl)*cos(la));float e=max(fwidth(la),1e-5);
  c=mix(c,mix(c,mute,.74),regA*(1.-smoothstep(-e,e,d)));
  float dx=.012;vec2 g=vec2(hgt(vec2(lo+dx/max(cos(la),.08),la))-hgt(vec2(lo-dx/max(cos(la),.08),la)),hgt(vec2(lo,la+dx))-hgt(vec2(lo,la-dx)))/(2.*dx);
  float l=ll.x;vec3 U=pitch(vec3(cos(la)*sin(l),sin(la),cos(la)*cos(l))),E=pitch(vec3(cos(l),0.,-sin(l))),N=pitch(vec3(-sin(la)*sin(l),cos(la),-sin(la)*cos(l))),n=normalize(U-relief*(g.x*E+g.y*N)),S=normalize(vec3(-.5,.62,.6));
  float sh=1.+.24*(dot(n,S)-dot(U,S)),lim=1.-.2*pow(1.-clamp(U.z,0.,1.),2.5);
  c*=clamp(sh,.72,1.14)*lim;
  c=mix(c,INK,.13*max(rule(la/(PI/6.)),rule(lo/(PI/6.))*step(abs(la),1.4)));
  c=mix(c,INK,regA*(1.-smoothstep(1.2,2.4,abs(d)/e)));o=vec4(c,1.);
}`;
const MAP_FRAGMENT = `${common(0)}in vec2 ll;out vec4 o;
uniform sampler2D ink;uniform float steps;uniform vec3 soil;
${LINES}vec3 ramp(float v){ // the bar's own colours, one per step
  float k=clamp(floor(v+.5),1.,steps-1.),fw=clamp(fwidth(v)*.7,1e-4,.5);
  return mix(texelFetch(ink,ivec2(int(k)-1,0),0).rgb,texelFetch(ink,ivec2(int(k),0),0).rgb,smoothstep(-fw,fw,v-k));
}
void main(){
  float la=ll.y,lo=ll.x+lon0;vec2 q=cell(grid,vec2(lo,la));float lw=max(fwidth(q.y),1e-4)*.7;
  vec3 c=mix(ramp(q.x),soil,smoothstep(.5-lw,.5+lw,q.y));
  float l=ll.x;vec3 U=pitch(vec3(cos(la)*sin(l),sin(la),cos(la)*cos(l)));
  c*=1.-.18*pow(1.-clamp(U.z,0.,1.),2.5);
  c=mix(c,INK,.16*max(rule(la/(PI/6.)),rule(lo/(PI/6.))*step(abs(la),1.4)));
  float edge=inside(gl_FragCoord.xy);o=vec4(c*edge,edge);
}`;
const coastVertex = (relief: number) => `${common(relief)}layout(location=0)in vec4 a;uniform float w;out float k;out float vis;
float W(float x){return mod(x+PI,2.*PI)-PI;}
void main(){
  float l1=W(a.x-lon0),l2=W(a.z-lon0);if(abs(l1-l2)>PI){if(l2>0.)l2-=2.*PI;else l2+=2.*PI;}
  vec4 p=clip(pos(l1,a.y,.006)),q=clip(pos(l2,a.w,.006));vec2 d=(q.xy-p.xy)*res;d=length(d)>0.?normalize(d):vec2(1,0);vec2 n=vec2(-d.y,d.x);
  bool first=gl_VertexID<2;float s=float(gl_VertexID&1)*2.-1.;vec4 r=first?p:q;r.xy+=(n*s+d*(first?-1.:1.)*.4)*w/res;k=s;
  float L=first?l1:l2,A=first?a.y:a.w;vis=smoothstep(.02,.22,pitch(vec3(cos(A)*sin(L),sin(A),cos(A)*cos(L))).z);gl_Position=r;
}`;
const COAST_FRAGMENT = `${common(0)}in float k;in float vis;out vec4 o;uniform float w,al;void main(){float a=al*vis*(1.-smoothstep(.45,1.,abs(k)))*inside(gl_FragCoord.xy);o=vec4(vec3(.09,.082,.227)*a,a);}`;

/** Coastline and border files: polylines of int16 [count, lon, lat, …] in 1/180 degrees, cut into short segments that follow the sphere. */
export function lineSegments(file: ArrayBuffer): Float32Array {
  const raw = new Int16Array(file);
  const out: number[] = [];
  for (let at = 0; at < raw.length; ) {
    const count = raw[at];
    for (let i = 0; i < count - 1; i += 1) {
      const [a, b, c, d] = [1, 2, 3, 4].map((k) => (raw[at + i * 2 + k] / 180) * RAD);
      const steps = Math.max(1, Math.ceil(Math.hypot((c - a) * Math.cos(b), d - b) / 0.02));
      for (let k = 0; k < steps; k += 1) {
        out.push(a + ((c - a) * k) / steps, b + ((d - b) * k) / steps, a + ((c - a) * (k + 1)) / steps, b + ((d - b) * (k + 1)) / steps);
      }
    }
    at += 1 + count * 2;
  }
  return new Float32Array(out);
}

export interface GlobePick {
  lon: number;
  lat: number;
}

export interface GlobeOptions {
  canvas: HTMLCanvasElement;
  /** The element whose box places and sizes the globe within the canvas. */
  stage: HTMLElement;
  onHover: (pick: GlobePick | null, x: number, y: number) => void;
  /** Shows a map in its published colours and lets it zoom, as the Maps page does. */
  published?: {
    onZoom: (zoom: number) => void;
  };
}

export interface GlobeHandle {
  setGrid: (grid: ClimateMapGrid) => void;
  /** The map to show (with `published`). */
  setMap: (map: MapReading) => void;
  zoomBy: (factor: number) => void;
  setCoastline: (segments: Float32Array) => void;
  /** Country borders, drawn finer and fainter than the coastline. */
  setBorders: (segments: Float32Array) => void;
  setRegion: (region: GlobeRegion | null) => void;
  setBand: (band: number | null) => void;
  destroy: () => void;
}

const channels = (color: number) => [color >> 16, (color >> 8) & 255, color & 255];
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

/** Returns null when WebGL 2 is unavailable. */
export function createGlobe({ canvas, stage, onHover, published }: GlobeOptions): GlobeHandle | null {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!context) return null;
  const gl = context;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let grid: ClimateMapGrid | null = null;
  let colors: number[] = [];
  const lines = {
    borders: { segments: new Float32Array(0), width: 1.5, alpha: 0.72 },
    coastline: { segments: new Float32Array(0), width: 1.6, alpha: 0.8 },
  };
  /** The globe's centre and radius within the canvas, in CSS pixels. */
  const disc = { x: 0, y: 0, radius: 300 };
  const start = published ? MAPS_START : START;
  const now = { ...start, zoom: 0 };
  /** Zoom is kept as a logarithm, so that steps feel even. */
  const goal = { ...start, zoom: 0 };
  const radius = () => disc.radius * Math.exp(now.zoom);
  const touches = new Map<number, [number, number]>();
  let pinch = 0;
  let region: GlobeRegion | null = null;
  let regionBox: number[] = [0, 0, 0, 0];
  let regionAmount = 0;
  let band: number | null = null;
  let shownBand = 0;
  let bandAmount = 0;
  let drag: { id: number; x: number; y: number; t: number; travel: number } | null = null;
  let velocity = [0, 0];
  // On the Maps page people read places, which should hold still.
  let spinning = !calm && !published;
  let visible = true;
  let dirty = true;
  let ratio = 1;
  let last = 0;
  let frame = 0;

  // ---- GL resources, rebuilt if the browser drops the context
  const compile = (vertex: string, fragment: string) => {
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? "Globe shader failed");
    const locations = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name)!;
    };
    return { program, at };
  };
  const COLUMNS = 480;
  const ROWS = 240;
  const INDEX_COUNT = COLUMNS * ROWS * 6;
  const build = () => {
    const relief = published ? 0 : RELIEF;
    const surface = compile(surfaceVertex(relief), published ? MAP_FRAGMENT : BANDS_FRAGMENT);
    const coast = compile(coastVertex(relief), COAST_FRAGMENT);
    const vertices = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
    const indices = new Uint32Array(INDEX_COUNT);
    let q = 0;
    for (let j = 0; j <= ROWS; j += 1) {
      for (let i = 0; i <= COLUMNS; i += 1) {
        vertices[q++] = ((i / COLUMNS) * 2 - 1) * Math.PI;
        vertices[q++] = (0.5 - j / ROWS) * Math.PI;
      }
    }
    q = 0;
    for (let j = 0; j < ROWS; j += 1) {
      for (let i = 0; i < COLUMNS; i += 1) {
        const a = j * (COLUMNS + 1) + i;
        const b = a + COLUMNS + 1;
        indices.set([a, b, a + 1, a + 1, b, b + 1], q);
        q += 6;
      }
    }
    const surfaceArray = gl.createVertexArray();
    gl.bindVertexArray(surfaceArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    const lineArray = () => {
      const array = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(0, 1);
      return { array, buffer };
    };
    const lineArrays = { borders: lineArray(), coastline: lineArray() };
    gl.bindVertexArray(null);
    // Unit 0 holds the grid, 1 its colours.
    for (let unit = 0; unit < (published ? 2 : 1); unit += 1) {
      const filter = unit === 0 ? gl.LINEAR : gl.NEAREST;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return { surface, coast, surfaceArray, lineArrays };
  };
  let resources = build();
  const uploadGrid = () => {
    if (!grid) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, GRID_WIDTH, GRID_HEIGHT, 0, gl.RG, gl.FLOAT, grid);
    if (!colors.length) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, colors.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(colors.flatMap((color) => [...channels(color), 255])));
  };
  const uploadLines = (kind: keyof typeof lines) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.lineArrays[kind].buffer);
    gl.bufferData(gl.ARRAY_BUFFER, lines[kind].segments, gl.STATIC_DRAW);
  };

  const setLines = (kind: keyof typeof lines, segments: Float32Array) => {
    lines[kind].segments = new Float32Array(segments);
    uploadLines(kind);
    dirty = true;
  };

  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!grid) return;
    for (const { program, at } of [resources.surface, resources.coast]) {
      gl.useProgram(program);
      gl.uniform2f(at("res"), canvas.width, canvas.height);
      gl.uniform2f(at("ctr"), disc.x * ratio, disc.y * ratio);
      gl.uniform1f(at("R"), radius() * ratio);
      gl.uniform1f(at("rim"), published ? disc.radius * ratio : 1e6);
      gl.uniform1f(at("lon0"), wrap(now.lon));
      gl.uniform1f(at("lat0"), now.lat);
      if (program === resources.surface.program && published) {
        gl.uniform1i(at("grid"), 0);
        gl.uniform1i(at("ink"), 1);
        gl.uniform1f(at("steps"), colors.length);
        const [r, g, b] = channels(LAND_COLOR);
        gl.uniform3f(at("soil"), r / 255, g / 255, b / 255);
        gl.bindVertexArray(resources.surfaceArray);
        gl.drawElements(gl.TRIANGLES, INDEX_COUNT, gl.UNSIGNED_INT, 0);
      } else if (program === resources.surface.program) {
        gl.uniform3fv(at("C"), BAND_COLORS.flatMap(rgb));
        gl.uniform1fv(at("B"), BAND_EDGES);
        gl.uniform3f(at("mute"), 0.9, 0.905, 0.95);
        gl.uniform3f(at("soil"), 0.655, 0.66, 0.77);
        gl.uniform1f(at("band"), shownBand);
        gl.uniform1f(at("bandA"), bandAmount);
        gl.uniform1f(at("regA"), regionAmount);
        gl.uniform4fv(at("reg"), regionBox);
        gl.bindVertexArray(resources.surfaceArray);
        gl.drawElements(gl.TRIANGLES, INDEX_COUNT, gl.UNSIGNED_INT, 0);
      } else {
        gl.depthMask(false);
        for (const kind of ["borders", "coastline"] as const) {
          const { segments, width, alpha } = lines[kind];
          if (!segments.length) continue;
          gl.uniform1f(at("w"), width * ratio);
          gl.uniform1f(at("al"), alpha);
          gl.bindVertexArray(resources.lineArrays[kind].array);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, segments.length / 4);
        }
        gl.depthMask(true);
      }
    }
    gl.bindVertexArray(null);
  };

  // ---- motion
  const limitLat = (lat: number) => clamp(lat, -MAX_LAT, MAX_LAT);
  const place = () => {
    const outer = canvas.getBoundingClientRect();
    const box = stage.getBoundingClientRect();
    disc.x = box.left - outer.left + box.width / 2;
    disc.y = box.top - outer.top + box.height / 2;
    disc.radius = box.width / 2;
    dirty = true;
  };
  const tick = (time: number) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((time - last) / 1000, 0.05);
    last = time;
    if (!visible || gl.isContextLost()) return;
    if (!drag) {
      if (spinning && !region) goal.lon += dt * 0.07;
      if (Math.abs(velocity[0]) + Math.abs(velocity[1]) > 1e-4) {
        goal.lon += velocity[0] * dt;
        goal.lat = limitLat(goal.lat + velocity[1] * dt);
        const friction = Math.exp(-dt * 3);
        velocity = velocity.map((v) => v * friction);
      }
    }
    const ease = (rate: number) => (calm ? 1 : 1 - Math.exp(-dt * rate));
    let moving = 0;
    for (const key of ["lon", "lat", "zoom"] as const) {
      const gap = goal[key] - now[key];
      now[key] += gap * (drag ? 1 : ease(9));
      moving += Math.abs(gap);
    }
    const bandGoal = band == null ? 0 : 1;
    const regionGoal = region ? 1 : 0;
    if (band != null) shownBand = band;
    moving += Math.abs(bandGoal - bandAmount) + Math.abs(regionGoal - regionAmount);
    bandAmount += (bandGoal - bandAmount) * ease(12);
    regionAmount += (regionGoal - regionAmount) * ease(5.5);
    if (moving > 1e-4 || dirty) {
      dirty = false;
      draw();
    }
  };

  // ---- pointer and keys
  const pick = (event: Pick<MouseEvent, "clientX" | "clientY">): { lon: number; lat: number } | null => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left - disc.x) / radius();
    const y = -(event.clientY - box.top - disc.y) / radius();
    const reach = x * x + y * y;
    if (reach > 1 || (published && reach > Math.exp(-2 * now.zoom))) return null;
    const z = Math.sqrt(1 - reach);
    const c = Math.cos(now.lat);
    const s = Math.sin(now.lat);
    const lat = Math.asin(clamp(y * c + z * s, -1, 1));
    const lon = Math.atan2(x, -y * s + z * c);
    return { lon: wrap(lon + now.lon) / RAD, lat: lat / RAD };
  };
  const read = (event: PointerEvent): boolean => {
    const at = pick(event);
    if (!at || !grid) {
      onHover(null, 0, 0);
      return false;
    }
    onHover(at, event.clientX, event.clientY);
    return true;
  };
  const zoomTo = (zoom: number) => {
    if (!published) return;
    // The place under the pointer moves away.
    onHover(null, 0, 0);
    goal.zoom = clamp(zoom, 0, Math.log(MAX_ZOOM));
    published.onZoom(Math.exp(goal.zoom));
  };
  const spread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const onDown = (event: PointerEvent) => {
    if (!pick(event)) return;
    if (published) {
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size === 2) {
        pinch = spread();
        drag = null;
        velocity = [0, 0];
        canvas.classList.remove("is-held");
        onHover(null, 0, 0);
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (touches.size > 2) return;
    }
    if (drag && drag.id !== event.pointerId) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, travel: 0 };
    spinning = false;
    velocity = [0, 0];
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("is-held");
    read(event);
  };
  const onMove = (event: PointerEvent) => {
    if (touches.has(event.pointerId)) touches.set(event.pointerId, [event.clientX, event.clientY]);
    if (touches.size >= 2) {
      const next = spread();
      if (pinch > 0 && next > 0) zoomTo(goal.zoom + Math.log(next / pinch));
      pinch = next;
      return;
    }
    if (!drag) {
      canvas.classList.toggle("is-off", !read(event));
      return;
    }
    if (event.pointerId !== drag.id) return;
    const travel = drag.travel + Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y);
    if (travel > TAP_PX || !published) onHover(null, 0, 0);
    const dx = -(event.clientX - drag.x) / radius();
    const dy = (event.clientY - drag.y) / radius();
    const dt = Math.max((event.timeStamp - drag.t) / 1000, 0.004);
    goal.lon += dx;
    goal.lat = limitLat(goal.lat + dy);
    velocity = [0.6 * velocity[0] + (0.4 * dx) / dt, 0.6 * velocity[1] + (0.4 * dy) / dt];
    drag = { id: drag.id, x: event.clientX, y: event.clientY, t: event.timeStamp, travel };
    dirty = true;
  };
  const onUp = (event: PointerEvent) => {
    touches.delete(event.pointerId);
    if (drag?.id !== event.pointerId) return;
    if (event.timeStamp - drag.t > 90 || calm) velocity = [0, 0];
    drag = null;
    canvas.classList.remove("is-held");
  };
  const onLeave = (event: PointerEvent) => {
    // On the Maps page a tapped value stays until the next touch, as on the flat map.
    if (!published || event.pointerType === "mouse") onHover(null, 0, 0);
  };
  // A finger that lands on the globe moves the globe and never the page; anywhere else on the canvas it scrolls as usual.
  let holding = false;
  const onTouchStart = (event: TouchEvent) => {
    holding = [...event.touches].some((touch) => pick(touch) != null);
  };
  const onTouchMove = (event: TouchEvent) => {
    if (holding && event.cancelable) event.preventDefault();
  };
  const onDouble = (event: MouseEvent) => {
    const at = pick(event);
    if (!published || !at) return;
    goal.lon = now.lon + wrap(at.lon * RAD - now.lon);
    goal.lat = limitLat(at.lat * RAD);
    zoomTo(goal.zoom + Math.log(1.8));
  };
  // A trackpad pinch arrives as a wheel event with Ctrl; plain scrolling stays with the page.
  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey || !pick(event)) return;
    event.preventDefault();
    zoomTo(goal.zoom - clamp(event.deltaY, -40, 40) * 0.01);
  };
  // Safari reports a trackpad pinch as gesture events instead. On touch screens they double the pointers above.
  let gestureZoom: number | null = null;
  const onGesture = (event: Event) => {
    if (touches.size) return;
    event.preventDefault();
    if (event.type === "gesturestart") gestureZoom = goal.zoom;
    else if (gestureZoom != null) zoomTo(gestureZoom + Math.log((event as Event & { scale: number }).scale));
  };
  const onKey = (event: KeyboardEvent) => {
    if (published && !event.ctrlKey && !event.metaKey && ["+", "=", "-", "0"].includes(event.key)) {
      event.preventDefault();
      zoomTo(event.key === "0" ? 0 : goal.zoom + (event.key === "-" ? -1 : 1) * Math.log(1.4));
      return;
    }
    const turn: Record<string, [number, number]> = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.2], ArrowDown: [0, -0.2] };
    const step = turn[event.key];
    if (!step) return;
    event.preventDefault();
    spinning = false;
    if (published) onHover(null, 0, 0);
    const share = Math.exp(-goal.zoom);
    goal.lon += step[0] * share;
    goal.lat = limitLat(goal.lat + step[1] * share);
  };
  const onLost = (event: Event) => event.preventDefault();
  const onRestored = () => {
    resources = build();
    uploadGrid();
    uploadLines("borders");
    uploadLines("coastline");
    dirty = true;
  };
  const listeners: Array<[string, EventListener]> = [
    ["pointerdown", onDown as EventListener],
    ["pointermove", onMove as EventListener],
    ["pointerup", onUp as EventListener],
    ["pointercancel", onUp as EventListener],
    ["pointerleave", onLeave as EventListener],
    ["touchstart", onTouchStart as EventListener],
    ["touchmove", onTouchMove as EventListener],
    ["keydown", onKey as EventListener],
    ["webglcontextlost", onLost],
    ["webglcontextrestored", onRestored],
  ];
  if (published) listeners.push(["dblclick", onDouble as EventListener], ["wheel", onWheel as EventListener], ["gesturestart", onGesture], ["gesturechange", onGesture]);
  for (const [type, listener] of listeners) canvas.addEventListener(type, listener, { passive: false });

  const sizes = new ResizeObserver(() => {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    place();
  });
  sizes.observe(canvas);
  sizes.observe(stage);
  const sight = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    dirty = true;
  });
  sight.observe(canvas);
  frame = requestAnimationFrame(tick);

  return {
    setGrid(next) {
      grid = next;
      uploadGrid();
      dirty = true;
    },
    setMap(next) {
      ({ grid, colors } = next);
      uploadGrid();
      dirty = true;
    },
    zoomBy(factor) {
      zoomTo(goal.zoom + Math.log(factor));
    },
    setCoastline(segments) {
      setLines("coastline", segments);
    },
    setBorders(segments) {
      setLines("borders", segments);
    },
    setRegion(next) {
      region = next;
      velocity = [0, 0];
      dirty = true;
      if (!next) return;
      spinning = false;
      const { box, look } = REGIONS[next];
      regionBox = box.map((degrees) => degrees * RAD);
      goal.lon = now.lon + wrap(look[0] * RAD - now.lon);
      goal.lat = look[1] * RAD;
    },
    setBand(next) {
      band = next;
      dirty = true;
    },
    destroy() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      for (const [type, listener] of listeners) canvas.removeEventListener(type, listener);
      // The Maps page makes a globe each time it switches; browsers allow only a few live contexts.
      // Strict mode destroys and recreates on the same canvas, whose context must survive that.
      window.setTimeout(() => canvas.isConnected || gl.getExtension("WEBGL_lose_context")?.loseContext());
    },
  };
}
