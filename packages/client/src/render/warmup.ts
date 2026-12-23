import type { Camera, InstancedBufferGeometry, InstancedMesh, Mesh, Object3D, Scene, WebGLRenderer } from 'three';

/**
 * Shader warm-up for the embedded page (dergirastgele, `?embed`). three prepares a mesh's shader the first time it is in a
 * drawn scene, even when it has nothing to draw, and waits for the driver: on Windows that froze the page for seconds
 * before the first picture, for some forty shaders (trains, boats, headstones...) of which a neighbourhood needs a few.
 * Here a mesh with nothing to draw is left out of the frame, and one that is new to the scene is drawn from the moment
 * its shader is ready, prepared off the main thread (KHR_parallel_shader_compile; without it three compiles as before).
 */
export function warmRenderer(renderer: WebGLRenderer, scene: Scene): { pending(): number; ready(): number } {
  const ready = new WeakSet<Object3D>(), asked = new WeakSet<Object3D>();
  let pending = 0, readyCount = 0;
  const draw = renderer.render.bind(renderer);
  const drawable = (o: Object3D) => { const m = o as Mesh & { isPoints?: boolean; isLine?: boolean; isSprite?: boolean }; return !!(m.isMesh || m.isPoints || m.isLine || m.isSprite); };
  const empty = (o: Object3D) => {
    const m = o as InstancedMesh, g = m.geometry as InstancedBufferGeometry | undefined;
    // a batch takes its colours (and with them another shader) at its first instance: not before
    const batch = (o as { isBatchedMesh?: boolean; _drawInfo?: unknown[] })._drawInfo;
    return batch?.length === 0 || (m.isInstancedMesh && m.count === 0) || (!!g?.isInstancedBufferGeometry && g.instanceCount === 0) || g?.drawRange?.count === 0;
  };
  renderer.render = (s: Object3D, camera: Camera) => {
    if (s !== scene) return draw(s, camera);
    const off: [Object3D, number][] = [], fresh: Object3D[] = [];
    scene.traverseVisible((o) => {
      if (!drawable(o) || ready.has(o)) { if (!drawable(o) || !empty(o)) return; }
      else if (!empty(o) && !asked.has(o)) { asked.add(o); fresh.push(o); }
      off.push([o, o.layers.mask]); // its own layers, not `visible`: children have shaders and turns of their own
    });
    if (fresh.length) {
      // compileAsync walks a root; this one holds just the newcomers, lit and fogged as in the real scene
      const group = { traverse: (f: (o: Object3D) => void) => fresh.forEach(f), traverseVisible: () => {} } as unknown as Object3D;
      pending += fresh.length;
      const done = () => { for (const o of fresh) ready.add(o); pending -= fresh.length; readyCount += fresh.length; };
      renderer.compileAsync(group, camera, scene).then(done, done);
    }
    for (const [o] of off) o.layers.mask = 0;
    try { draw(scene, camera); } finally { for (const [o, mask] of off) o.layers.mask = mask; }
  };
  return { pending: () => pending, ready: () => readyCount };
}
