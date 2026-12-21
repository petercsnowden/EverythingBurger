/* The museum's sky: a smooth gradient instead of a sky picture (no picture to load, decode or keep in memory).
   Colours are red, green, blue from 0 to 1 and are the same ones the old sunset picture had: orange at the horizon, plum above it,
   deep violet overhead. Edit them here and the live sky AND photos follow. (Night blue and storm greys live in weather.js.) */
export const SKY_GRADIENT = {
    horizon: [0.98, 0.62, 0.30],
    mid: [0.62, 0.24, 0.36],
    top: [0.20, 0.10, 0.34],
    midAt: 0.5,         // how high above the horizon (0 = horizon, 1 = straight up) the plum band sits
    topFrom: 0.10,       // the violet starts to take over here...
    topTo: 0.90,         // ...and is complete here
};

/* How bright the far mountain ring and ground are, compared with how they came out of the model (1 = as before, lower = dimmer).
   Used by the museum (live view and photos) and the bedroom window. */
export const FAR_BRIGHTNESS = 0.7;

const f = n => Number(n).toFixed(5);
const v3 = a => `vec3(${a.map(f).join(', ')})`;
const GLSL = `
vec3 skyGradient(vec3 d) {
    float el = max(normalize(d).y, 0.0);
    float g1 = smoothstep(0.0, ${f(SKY_GRADIENT.midAt)}, el), g2 = smoothstep(${f(SKY_GRADIENT.topFrom)}, ${f(SKY_GRADIENT.topTo)}, el);
    return mix(mix(${v3(SKY_GRADIENT.horizon)}, ${v3(SKY_GRADIENT.mid)}, g1), ${v3(SKY_GRADIENT.top)}, g2);
}
vec3 skyToLinear(vec3 c) { return mix(pow(c * 0.9478672986 + 0.0521327014, vec3(2.4)), c * 0.0773993808, vec3(lessThanEqual(c, vec3(0.04045)))); }
`;

/* Gives a dome material the gradient (the live dome multiplies its colour; the photo-light dome multiplies its glow). */
export function applyDomeGradient(mat, emissive = false) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        prev?.call(mat, shader, renderer);
        shader.vertexShader = 'varying vec3 vGradDir;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGradDir = (modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;');
        const hook = emissive ? '#include <emissivemap_fragment>' : '#include <map_fragment>';
        const put = emissive ? 'totalEmissiveRadiance *= skyToLinear(skyGradient(vGradDir));' : 'diffuseColor.rgb *= skyToLinear(skyGradient(vGradDir));';
        shader.fragmentShader = 'varying vec3 vGradDir;\n' + GLSL + shader.fragmentShader.replace(hook, hook + '\n ' + put);
    };
    const key = mat.customProgramCacheKey?.bind(mat);
    mat.customProgramCacheKey = () => (key ? key() : '') + 'skyGrad1' + (emissive ? 'e' : 'd');
    mat.needsUpdate = true;
}

/* The same gradient for a plain colour (0-1, as drawn on a picture), used when a photo paints the sky. */
export function skyBase(el, sm, mix) {
    const g1 = sm(0, SKY_GRADIENT.midAt, el), g2 = sm(SKY_GRADIENT.topFrom, SKY_GRADIENT.topTo, el), h = SKY_GRADIENT.horizon, m = SKY_GRADIENT.mid, t = SKY_GRADIENT.top;
    return [0, 1, 2].map(i => mix(mix(h[i], m[i], g1), t[i], g2));
}
