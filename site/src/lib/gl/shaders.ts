// GLSL of the preview. The tone pass undoes the base's tone mapping to get back to
// scene light, develops it again as OmaRAW's modules would and maps it to the display;
// the frame pass places the developed picture in the output and adds the finish.

export const VS = `#version 300 es
in vec2 pos;
void main() { gl_Position = vec4(pos, 0.0, 1.0); }
`;

const COMMON = `
float toLin(float c) { return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4); }
float toSrgb(float c) { c = clamp(c, 0.0, 1.0); return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055; }
vec3 lin(vec3 c) { return vec3(toLin(c.r), toLin(c.g), toLin(c.b)); }
vec3 srgb(vec3 c) { return vec3(toSrgb(c.r), toSrgb(c.g), toSrgb(c.b)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

export const TONE_FS = `#version 300 es
precision highp float;
uniform sampler2D base, wide, fine, lut;
uniform vec3 wb;
uniform float zoneOffset, ev, c0, c1, clarity, detail, dehaze, dehazeGain, chroma, vibrance, lutSize, lutAmount, grey;
uniform float zones[9];
out vec4 color;
${COMMON}

// sigmoid as a log-logistic curve through (grey, grey): y = x^p / (x^p + k^p)
float kOf(float p) { return grey * pow((1.0 - grey) / grey, 1.0 / p); }
vec3 curve(vec3 x, float p) { float k = pow(kOf(p), p); vec3 xp = pow(max(x, vec3(0.0)), vec3(p)); return xp / (xp + k); }
vec3 uncurve(vec3 y, float p) { y = clamp(y, vec3(1e-5), vec3(0.996)); return kOf(p) * pow(y / (1.0 - y), vec3(1.0 / p)); }

float zoneGain(float y) {
  float e = clamp(log2(max(y, 1e-6)) + zoneOffset, -8.0, 0.0) + 8.0;
  int i = int(floor(min(e, 7.999)));
  return mix(zones[i], zones[i + 1], e - float(i));
}

vec3 sampleLut(vec3 c) {
  float n = lutSize;
  vec3 s = clamp(c, 0.0, 1.0) * (n - 1.0);
  float b0 = floor(s.b), b1 = min(b0 + 1.0, n - 1.0);
  vec2 uv = (s.rg + 0.5) / vec2(n * n, n);
  vec3 a = texture(lut, uv + vec2(b0 / n, 0.0)).rgb;
  vec3 b = texture(lut, uv + vec2(b1 / n, 0.0)).rgb;
  return mix(a, b, s.b - b0);
}

void main() {
  ivec2 size = textureSize(base, 0);
  vec2 uv = gl_FragCoord.xy / vec2(size);
  vec3 d = lin(texture(base, uv).rgb);
  vec3 x = uncurve(d, c0);

  // dehaze: take away (or add) a share of the local haze, the blurred darkest channel
  if (dehaze != 0.0) {
    vec3 w = uncurve(lin(texture(wide, uv).rgb), c0);
    float haze = min(w.r, min(w.g, w.b));
    x = max(x - dehaze * haze, vec3(0.0)) * (1.0 + dehaze * dehazeGain);
  }
  x *= wb * exp2(ev);
  float y = luma(x);
  float z = zoneGain(y);
  // local contrast on log luminance: clarity at a wide radius, texture at a fine one
  if (clarity != 0.0 || detail != 0.0) {
    float yw = luma(uncurve(lin(texture(wide, uv).rgb), c0) * wb * exp2(ev));
    float yf = luma(uncurve(lin(texture(fine, uv).rgb), c0) * wb * exp2(ev));
    float ly = log2(max(y, 1e-6));
    float keep = smoothstep(-9.0, -5.0, ly) * (1.0 - smoothstep(-0.5, 1.5, ly));
    z += keep * (clarity * (ly - log2(max(yw, 1e-6))) + detail * (ly - log2(max(yf, 1e-6))));
  }
  x *= exp2(z);
  vec3 o = curve(x, c1);

  // colour balance: chroma moves every colour from grey, vibrance the dull ones more
  float l = luma(o);
  float mx = max(o.r, max(o.g, o.b)), mn = min(o.r, min(o.g, o.b));
  float sat = mx > 1e-5 ? (mx - mn) / mx : 0.0;
  o = l + (o - l) * max(0.0, 1.0 + chroma + vibrance * (1.0 - sat));

  vec3 s = srgb(o);
  if (lutAmount != 0.0) s = mix(s, sampleLut(s), lutAmount);
  color = vec4(clamp(s, 0.0, 1.0), 1.0);
}
`;

export const FRAME_FS = `#version 300 es
precision highp float;
uniform sampler2D dev;
uniform mat3 map;
uniform vec2 outSize;
uniform float vignette, vigStart, grain, grainSize;
out vec4 color;
${COMMON}

float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec2 o = vec2(gl_FragCoord.x / outSize.x, 1.0 - gl_FragCoord.y / outSize.y);
  vec2 b = (map * vec3(o, 1.0)).xy;
  vec3 c = texture(dev, b).rgb;
  if (vignette != 0.0) {
    vec2 q = (o - 0.5) * 2.0;
    q.x *= outSize.x / max(outSize.x, outSize.y);
    q.y *= outSize.y / max(outSize.x, outSize.y);
    float r = length(q) / 1.4142;
    float f = smoothstep(vigStart, 1.0, r);
    c = srgb(lin(c) * max(0.0, 1.0 + vignette * f));
  }
  if (grain > 0.0) {
    float n = noise(gl_FragCoord.xy / grainSize) + noise(gl_FragCoord.xy / (grainSize * 2.3) + 17.0) - 1.0;
    float m = luma(c);
    c += grain * n * 4.0 * m * (1.0 - m);
  }
  color = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;
