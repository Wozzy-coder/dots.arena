import * as THREE from 'three';
import type { Avatar } from '../../shared/types';
import { AvatarModel } from './avatars';
import { webglAvailable } from './scene3d';

export function preview(host: HTMLElement, still: boolean) {
  if (!webglAvailable()) return null; const r = new THREE.WebGLRenderer({ antialias: true, alpha: true }), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(28, 1, 0.1, 30), sun = new THREE.DirectionalLight('#fff3dc', 2.4); sun.position.set(-2, 4, 4); s.add(sun, new THREE.HemisphereLight('#e6f7ff', '#ffe2b8', 1.8)); c.position.set(0, 1.5, 4.9); c.lookAt(0, 0.98, 0); host.append(r.domElement);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.1, 40), new THREE.MeshStandardMaterial({ color: '#8adfbd', roughness: 0.8 })); base.position.y = -0.05; s.add(base); let m: AvatarModel | null = null, raf = 0, last = performance.now(), spin = 0.35, hi = 0;
  const loop = (now: number) => { raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; const w = host.clientWidth, h = host.clientHeight; if (r.domElement.width !== Math.round(w * r.getPixelRatio()) || r.domElement.height !== Math.round(h * r.getPixelRatio())) { r.setPixelRatio(Math.min(2, devicePixelRatio)); r.setSize(w, h); c.aspect = w / h; c.updateProjectionMatrix(); } hi -= dt; m?.update(dt, now / 1000, { moving: false, emote: hi > 0 ? 'wave' : null }, still); if (m) m.root.rotation.y = still ? spin : Math.sin(now / 1600) * 0.45; r.render(s, c); }; raf = requestAnimationFrame(loop);
  return { set(a: Avatar) { const k = JSON.stringify(a); if (m?.key === k) return; m?.dispose(); m = new AvatarModel(a); s.add(m.root); hi = 1.4; }, stop() { cancelAnimationFrame(raf); m?.dispose(); r.dispose(); r.domElement.remove(); } };
}
