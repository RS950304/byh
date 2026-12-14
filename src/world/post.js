// 桌面后期（美术圣经 3.6）：柔光溢出 + 1 像素的轻柔化。不做色块化滤镜（色块感来自着色本身）。
// 手机（quality='low'）不创建它，柔光靠各发光体自带的光晕贴片。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const POST = { threshold: 0.93, strength: 0.45, radius: 0.6, soften: 0.5 };

export function createPost({ renderer, scene, camera }) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(size.clone(), POST.strength, POST.radius, POST.threshold);
  composer.addPass(bloom);
  const finish = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / size.x, 1 / size.y) }, uSoften: { value: POST.soften } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSoften;
      varying vec2 vUv;
      // 多重采样会把叶片边缘的插值量外推，偶尔冒出负值或非数，转色彩空间后成黑点；这里把坏点丢掉，用邻居补
      vec4 tap(vec2 uv) {
        vec3 c = texture2D(tDiffuse, uv).rgb;
        float ok = step(0.0, min(c.r, min(c.g, c.b))) * step(max(c.r, max(c.g, c.b)), 64.0);
        return ok > 0.5 ? vec4(c, 1.0) : vec4(0.0);
      }
      void main() {
        vec4 c0 = tap(vUv);
        vec4 b = tap(vUv + uTexel * vec2(1.0, 0.0)) + tap(vUv - uTexel * vec2(1.0, 0.0))
               + tap(vUv + uTexel * vec2(0.0, 1.0)) + tap(vUv - uTexel * vec2(0.0, 1.0));
        vec4 s = b + c0;
        vec3 avg = s.rgb / max(s.a, 1.0);
        vec3 c = mix(avg, mix(c0.rgb, avg, uSoften), c0.a);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  composer.addPass(finish);
  return {
    composer, bloom,
    render() { composer.render(); },
    setSize(w, h, pr) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      finish.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
    },
  };
}
