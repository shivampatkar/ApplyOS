import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  TorusGeometry,
  WebGLRenderer,
  type BufferGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export function mountFolder(canvas: HTMLCanvasElement, motion: MediaQueryList) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(208, 140, false);
  const scene = new Scene();
  const camera = new OrthographicCamera(-2.6, 2.6, 1.75, -1.75, 0.1, 20);
  camera.position.z = 8;
  const folder = new Group();
  const key = new DirectionalLight(0xfff5e5, 2.15);
  key.position.set(-4, 6, 5);
  scene.add(folder, key, new HemisphereLight(0xffffff, 0xffd3eb, 1.85));

  function piece(
    parent: Group,
    geometry: BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new Mesh(
      geometry,
      new MeshStandardMaterial({ color, roughness: 0.55 }),
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const box = (w: number, h: number, depth: number) =>
    new RoundedBoxGeometry(w, h, depth, 4, 0.14);
  piece(folder, box(2.8, 1.85, 0.24), "#f39a21", 0, -0.3, -0.32);
  piece(folder, box(1.22, 0.6, 0.24), "#f39a21", -0.79, 0.57, -0.32);
  piece(folder, box(1.68, 1.6, 0.16), "#a98aff", -0.29, 0.26, -0.1).rotation.z =
    0.18;
  const note = new Group();
  note.position.set(0.25, 0.44, 0.09);
  note.rotation.z = -0.16;
  folder.add(note);
  piece(note, box(1.55, 1.6, 0.16), "#fffdf8", 0, 0, 0);
  piece(note, box(0.32, 0.11, 0.11), "#3862ed", -0.145, 0.32, 0.09).rotation.z =
    -0.78;
  piece(note, box(0.55, 0.11, 0.11), "#3862ed", 0.12, 0.4, 0.09).rotation.z =
    0.8;

  const face = new Group();
  face.position.set(0, -0.49, 0.39);
  face.rotation.x = 0.19;
  folder.add(face);
  piece(face, box(2.94, 1.55, 0.32), "#ffbe37", 0, 0, 0);
  for (const side of [-1, 1]) {
    piece(
      face,
      new SphereGeometry(0.088),
      "#302235",
      side * 0.45,
      0.07,
      0.17,
    ).scale.y = 1.55;
    piece(
      face,
      new SphereGeometry(0.105),
      "#ff8061",
      side * 0.69,
      -0.09,
      0.15,
    ).scale.set(1.4, 0.68, 0.4);
  }
  piece(
    face,
    new TorusGeometry(0.18, 0.036, 12, 32, Math.PI),
    "#302235",
    0,
    0,
    0.18,
  ).rotation.z = Math.PI;
  for (const side of [-1, 1]) {
    const color = side === 1 ? "#ab85ff" : "#54dbb8";
    const star = new Group();
    star.position.set(side * 1.92, side * 0.33 + 0.49, 0);
    star.rotation.z = side * 0.24;
    scene.add(star);
    piece(star, box(0.14, 0.59, 0.14), color, 0, 0, 0);
    piece(star, box(0.49, 0.14, 0.14), color, 0, 0, 0);
  }

  // Only render during interaction or when returning to the resting pose.
  let frame = 0;
  let targetX = 0;
  let targetY = 0;
  let x = 0;
  let y = 0;
  function draw() {
    frame = 0;
    if (context.isContextLost()) return;
    x += (targetX - x) * 0.18;
    y += (targetY - y) * 0.18;
    folder.rotation.set(0.14 - y * 0.22, -0.22 + x * 0.45, 0.09);
    renderer.render(scene, camera);
    canvas.dataset.ready = "";
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > 0.002)
      frame = requestAnimationFrame(draw);
  }
  function move(event: PointerEvent) {
    if (motion.matches) return;
    targetX = event.offsetX / 104 - 1;
    targetY = event.offsetY / 70 - 1;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function reset() {
    targetX = targetY = 0;
    if (motion.matches) x = y = 0;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function lost() {
    cancelAnimationFrame(frame);
    frame = 0;
    delete canvas.dataset.ready;
  }
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerleave", reset);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", reset);
  motion.addEventListener("change", reset);
  draw();
  return () => {
    lost();
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerleave", reset);
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", reset);
    motion.removeEventListener("change", reset);
    scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
    });
    renderer.dispose();
  };
}
