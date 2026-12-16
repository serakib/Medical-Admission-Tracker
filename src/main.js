import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './style.css';

gsap.registerPlugin(ScrollTrigger);

const progress = document.querySelector('#progress-bar');
const updateProgress = () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  progress.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
};
addEventListener('scroll', updateProgress, { passive: true });
updateProgress();

const canvas = document.querySelector('#universe-canvas');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let renderer;
let frame = 0;

if (canvas && !matchMedia('(max-width: 700px)').matches) {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
    renderer.setSize(canvas.clientWidth || 520, canvas.clientHeight || 520, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.z = 8;
    const group = new THREE.Group();
    scene.add(group);

    const geometry = new THREE.IcosahedronGeometry(1.22, 2);
    const material = new THREE.MeshStandardMaterial({
      color: 0x87a9ff, metalness: 0.62, roughness: 0.24,
      wireframe: true, transparent: true, opacity: 0.72
    });
    const core = new THREE.Mesh(geometry, material);
    group.add(core);
    const inner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.72, 1),
      new THREE.MeshBasicMaterial({ color: 0x9d8cff, wireframe: true, transparent: true, opacity: 0.3 })
    );
    group.add(inner);
    const points = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(Array.from({ length: 180 }, () => new THREE.Vector3(
        (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 5
      ))),
      new THREE.PointsMaterial({ color: 0x8297c9, size: 0.018, transparent: true, opacity: 0.65 })
    );
    scene.add(points);
    scene.add(new THREE.AmbientLight(0x9aabff, 1.5));
    const key = new THREE.PointLight(0x9e8aff, 22);
    key.position.set(3, 2, 4);
    scene.add(key);

    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(canvas);
    resize();

    if (!reducedMotion) {
      gsap.to(group.rotation, {
        y: Math.PI * 1.25, x: 0.55, ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 }
      });
      gsap.to(group.position, {
        y: -1.1, ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 }
      });
    }
    const render = () => {
      frame = requestAnimationFrame(render);
      if (!reducedMotion) {
        core.rotation.y += 0.0018;
        inner.rotation.x -= 0.0012;
        points.rotation.y += 0.00015;
      }
      renderer.render(scene, camera);
    };
    render();
  } catch (error) {
    console.warn('3D scene unavailable; CSS visuals remain active.', error);
  }
}

if (!reducedMotion) {
  gsap.utils.toArray('.manifesto h2, .section-heading, .platform-card, .closing h2').forEach((element) => {
    gsap.from(element, {
      y: 54, opacity: 0, duration: 0.9, ease: 'power3.out',
      scrollTrigger: { trigger: element, start: 'top 86%', once: true }
    });
  });
  gsap.to('.manifesto-line', {
    opacity: 1, y: 0, ease: 'none',
    scrollTrigger: { trigger: '.manifesto', start: 'top 65%', end: 'bottom 70%', scrub: true }
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && frame) cancelAnimationFrame(frame);
});
