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
uniform float zoneOffset, ev, c0, c1, clarity, detail, dehaze, hazeMin, chroma, vibrance0, vibrance1, chromaBase, saturation, satDark, lutSize, lutAmount, grey;
uniform float zones[9];
uniform bool mixOn, curveOn, curveLinked;
uniform float mixHue[8], mixSat[8], mixBright[8], mixOffset, mixWidth, mixHueK, mixSatK, mixBrightK, mixDarkK;
uniform mat3 prim;
uniform vec3 lift, air, haloTint;
uniform sampler2D halo;
uniform float haloAmount;
uniform sampler2D curves;
uniform float curveGamma, curveScale;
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

const mat3 TO_LMS = mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005);
const mat3 TO_LAB = mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660);
// OmaRAW works in Rec. 2020
const mat3 TO_2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0114, 0.8956);
const mat3 FROM_2020 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);

// the colour equalizer: eight hues 45 degrees apart, each bends what lies around it
vec3 mixer(vec3 x) {
  vec3 lab = TO_LAB * pow(max(TO_LMS * max(x, vec3(0.0)), vec3(0.0)), vec3(1.0 / 3.0));
  float ch = length(lab.yz), h = degrees(atan(lab.z, lab.y));
  float dh = 0.0, ds = 0.0, db = 0.0, sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float d = (mod(h - mixOffset - 45.0 * float(i) + 540.0, 360.0) - 180.0) / 45.0;
    float w = exp(-0.5 * d * d / (mixWidth * mixWidth));
    sum += w;
    dh += w * mixHue[i];
    ds += w * (pow(max(mixSat[i], 0.0), mixSatK) - 1.0);
    float lb = log2(max(mixBright[i], 0.05));
    db += w * lb * (lb < 0.0 ? mixDarkK : mixBrightK);
  }
  float k = min(1.0, 1.15 / sum) * smoothstep(0.0, 0.03, ch / max(lab.x, 1e-4));
  h = radians(h + k * dh * mixHueK);
  float g = exp2(k * db / 3.0);
  ch *= max(0.0, 1.0 + k * ds) * g;
  vec3 lms = inverse(TO_LAB) * vec3(lab.x * g, ch * cos(h), ch * sin(h));
  return inverse(TO_LMS) * (lms * lms * lms);
}

float curveOf(float x, int c) {
  float t = pow(max(x, 0.0) * curveScale, 1.0 / curveGamma);
  float u = min(t, 1.0) * 256.0;
  int i = int(min(floor(u), 255.0));
  float y = mix(texelFetch(curves, ivec2(i, 0), 0)[c], texelFetch(curves, ivec2(i + 1, 0), 0)[c], u - float(i));
  if (t > 1.0) y *= t;
  return pow(max(y, 0.0), curveGamma) / curveScale;
}
vec3 rgbCurve(vec3 x) {
  vec3 w = max(TO_2020 * x, vec3(0.0));
  if (curveLinked) {
    // one curve for all moves the luminance and leaves the colour
    float l = max(dot(w, vec3(0.2627, 0.6780, 0.0593)), 1e-7);
    w *= curveOf(l, 0) / l;
  } else w = vec3(curveOf(w.r, 0), curveOf(w.g, 1), curveOf(w.b, 2));
  return FROM_2020 * w;
}

// colour balance in scene light, as colorbalancergb does it: chroma and vibrance move a
// colour from white at one luminance (Kirk's Yrg), saturation trades its lightness for colour
const mat3 XYZ = mat3(0.4124564, 0.2126729, 0.0193339, 0.3575761, 0.7151522, 0.1191920, 0.1804375, 0.0721750, 0.9503041);
const mat3 LMS06 = mat3(0.257085, -0.394427, 0.064856, 0.859943, 1.175800, -0.076250, -0.031061, 0.106423, 0.559067);
const mat3 GRADE = mat3(1.0877193, -0.0877193, 0.0, -0.6666667, 1.6666667, 0.0, 0.0206186, -0.0515464, 1.0309278);
const vec3 WHITE = vec3(0.21902143, 0.54371398, 0.23726459);
float vib(float v, float c) { return v * (1.0 - pow(max(c, 1e-4), abs(v))); }
vec3 balance(vec3 x) {
  if (chroma != 0.0 || vibrance1 != vibrance0) {
    vec3 lms = LMS06 * (XYZ * max(x, vec3(0.0)));
    float a = lms.r + lms.g + lms.b;
    if (a > 1e-7) {
      vec3 d = GRADE * (lms / a) - WHITE;
      float c = length(d.rg);
      // the base already carries the start's own chroma and vibrance
      float f0 = max(1.0 + chromaBase + vib(vibrance0, c), 0.2);
      float f1 = max(1.0 + chromaBase + chroma + vib(vibrance1, c / f0), 0.0);
      vec3 l2 = inverse(GRADE) * (WHITE + d * (f1 / f0));
      const vec3 Y = vec3(0.68990272, 0.34832189, 0.0);
      l2 *= dot(lms, Y) / max(dot(l2, Y), 1e-7);
      x = max(inverse(XYZ) * (inverse(LMS06) * l2), vec3(0.0));
    }
  }
  if (saturation != 0.0) {
    vec3 lab = TO_LAB * pow(max(TO_LMS * x, vec3(0.0)), vec3(1.0 / 3.0));
    float c = length(lab.yz), k = max(0.0, 1.0 + saturation), c2 = c * k;
    lab.x = sqrt(max(lab.x * lab.x - satDark * (c2 * c2 - c * c), 0.25 * lab.x * lab.x));
    lab.yz *= k;
    vec3 lms = inverse(TO_LAB) * lab;
    x = max(inverse(TO_LMS) * (lms * lms * lms), vec3(0.0));
  }
  return x;
}

void main() {
  ivec2 size = textureSize(base, 0);
  vec2 uv = gl_FragCoord.xy / vec2(size);
  vec3 d = lin(texture(base, uv).rgb);
  vec3 x = uncurve(d, c0);

  // dehaze as hazeremoval does it: how much of the air's light the darkest channel holds
  // says how thick the haze is there; what lies behind it is brought back from the air
  if (dehaze != 0.0) {
    vec3 w = uncurve(lin(texture(fine, uv).rgb), c0) / air;
    float t = max(1.0 - dehaze * min(w.r, min(w.g, w.b)), hazeMin);
    x = max((x - air) / t + air, vec3(0.0));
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
  x = FROM_2020 * (prim * (TO_2020 * x));
  x = max(x + lift, vec3(0.0));
  if (mixOn) x = mixer(x);
  if (curveOn) x = rgbCurve(x);
  x = balance(x);
  if (haloAmount > 0.0) {
    float h = texture(halo, uv).r;
    h *= h;
    x += haloAmount * haloTint * h / max(1.0 - h, 0.004);
  }
  vec3 o = curve(x, c1);

  vec3 s = srgb(o);
  if (lutAmount != 0.0) s = mix(s, sampleLut(s), lutAmount);
  color = vec4(clamp(s, 0.0, 1.0), 1.0);
}
`;

/** The light that halates: what is brighter than the threshold after the edit's exposure, small. */
export const HALO_FS = `#version 300 es
precision highp float;
uniform sampler2D base;
uniform vec3 wb;
uniform vec2 px;
uniform float ev, c0, grey, haloFrom;
out vec4 color;
${COMMON}
float kOf(float p) { return grey * pow((1.0 - grey) / grey, 1.0 / p); }
vec3 uncurve(vec3 y, float p) { y = clamp(y, vec3(1e-5), vec3(0.996)); return kOf(p) * pow(y / (1.0 - y), vec3(1.0 / p)); }
void main() {
  float s = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    float l = luma(uncurve(lin(texture(base, (gl_FragCoord.xy + vec2(i, j) * 0.33) * px).rgb), c0) * wb * exp2(ev));
    s += max(l - haloFrom, 0.0) / 9.0;
  }
  // room above white in eight bits
  color = vec4(vec3(sqrt(s / (s + 1.0))), 1.0);
}
`;

/** One direction of the blur: a tight core and a wide skirt, as light scattered in the film base. */
export const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 dir;
uniform float sigma;
out vec4 color;
float dec(float v) { v = v * v; return v / max(1.0 - v, 0.004); }
void main() {
  vec2 size = vec2(textureSize(src, 0));
  float sum = 0.0, w = 0.0;
  int n = int(min(48.0, ceil(sigma * 3.0)));
  for (int i = -n; i <= n; i++) {
    float d = float(i) / sigma, g = exp(-0.5 * d * d);
    sum += g * dec(texture(src, (gl_FragCoord.xy + dir * float(i)) / size).r);
    w += g;
  }
  float s = sum / w;
  color = vec4(vec3(sqrt(s / (s + 1.0))), 1.0);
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
