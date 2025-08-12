import React, { useRef, useEffect, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

// Default export a single React component you can paste in a CRA/Vite app.
// Usage: import ParticleField from './ParticleField'; <ParticleField />

export default function ParticleField() {
  const mountRef = useRef(null);
  const [params, setParams] = useState({
    size: 200, // grid size (nxn)
    spacing: 0.15,
    pointSize: 3.0,
    timeSpeed: 1.0,
    strength: 2.0,
    falloff: 1.8,
    mode: "attractor", // attractor | repeller | wave
  });

  // Attractor state controlled by keyboard/mouse
  const attractorRef = useRef(new THREE.Vector3(0, 0, 0));
  const pausedRef = useRef(false);

  useEffect(() => {
    let width = mountRef.current.clientWidth;
    let height = mountRef.current.clientHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
    camera.position.set(0, 6, 12);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mountRef.current.appendChild(renderer.domElement);

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    // Lights
    const amb = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(amb);
    const dir = new THREE.DirectionalLight(0xffffff, 0.5);
    dir.position.set(5, 10, 7);
    scene.add(dir);

    // Create a grid of points (geometry buffers)
    const N = params.size;
    const spacing = params.spacing;
    const num = N * N;

    const positions = new Float32Array(num * 3);
    const uv = new Float32Array(num * 2);

    let i = 0;
    for (let ix = 0; ix < N; ix++) {
      for (let iz = 0; iz < N; iz++) {
        const x = (ix - N / 2) * spacing;
        const z = (iz - N / 2) * spacing;
        positions[i * 3 + 0] = x;
        positions[i * 3 + 1] = 0; // y will be displaced in shader
        positions[i * 3 + 2] = z;
        uv[i * 2 + 0] = ix / (N - 1);
        uv[i * 2 + 1] = iz / (N - 1);
        i++;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));

    // Shaders: displace by Gaussian-like force from attractor, with time noise
    const vertexShader = `
      uniform float time;
      uniform float strength;
      uniform float falloff;
      uniform vec3 attractor;
      uniform float mode; // 0 attractor, 1 repeller, 2 wave
      uniform float pointSize;
      varying float vHeight;
      varying vec2 vUv;

      // Simple 2D pseudo-random noise
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        vec2 u = f*f*(3.0-2.0*f);
        return mix(a, b, u.x) + (c - a)*u.y*(1.0 - u.x) + (d - b)*u.x*u.y;
      }

      void main() {
        vUv = uv;
        vec3 pos = position;
        // distance to attractor in xz plane
        vec2 p = vec2(pos.x, pos.z);
        vec2 a = vec2(attractor.x, attractor.z);
        float d = distance(p, a);
        float f = strength * exp(-pow(d, falloff));
        if (mode < 0.5) {
          // attractor: pull up
          pos.y += f;
        } else if (mode < 1.5) {
          // repeller: push down
          pos.y -= f;
        } else {
          // wave mode: time-based sinusoidal + subtle noise
          pos.y += 0.6 * sin( (p.x+p.y)*2.0 + time*1.2 ) + 0.3*noise(p*3.0 + time);
        }
        // small overall undulation
        pos.y += 0.05 * noise(p*10.0 + time*0.4);
        vHeight = pos.y;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = pointSize * (300.0 / -mvPosition.z); // perspective size
        gl_Position = projectionMatrix * mvPosition;
      }
    `;

    const fragmentShader = `
      varying float vHeight;
      varying vec2 vUv;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard; // circular points
        float brightness = smoothstep(0.5, 0.0, r);
        // color ramp depending on height
        vec3 cold = vec3(0.05, 0.0, 0.25);
        vec3 warm = vec3(1.0, 0.1, 0.8);
        float t = clamp((vHeight + 1.0) * 0.5, 0.0, 1.0);
        vec3 color = mix(cold, warm, t);
        gl_FragColor = vec4(color * brightness, brightness);
      }
    `;

    const uniforms = {
      time: { value: 0 },
      strength: { value: params.strength },
      falloff: { value: params.falloff },
      attractor: { value: attractorRef.current },
      mode: { value: 0 },
      pointSize: { value: params.pointSize },
    };

    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    // Ground plane for raycasting and visual reference (invisible)
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    plane.rotation.x = -Math.PI / 2;
    scene.add(plane);

    // Visual marker for attractor
    const markerGeo = new THREE.SphereGeometry(0.12, 12, 12);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xff00ff });
    const marker = new THREE.Mesh(markerGeo, markerMat);
    scene.add(marker);

    // Raycaster for mouse
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    // Resize
    function onResize() {
      width = mountRef.current.clientWidth;
      height = mountRef.current.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    }
    window.addEventListener("resize", onResize);

    // Mouse interaction: move attractor to mouse on plane
    function onMouseMove(e) {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObject(plane);
      if (intersects.length > 0 && e.buttons === 1) {
        const p = intersects[0].point;
        attractorRef.current.set(p.x, 0, p.z);
      }
    }
    renderer.domElement.addEventListener("mousemove", onMouseMove);

    // Keyboard control for attractor: WASD + QE up/down
    const keyState = {};
    function onKeyDown(e) {
      keyState[e.code] = true;
      if (e.code === "Space") pausedRef.current = !pausedRef.current;
    }
    function onKeyUp(e) {
      keyState[e.code] = false;
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Animation loop
    let start = performance.now();
    let raf;
    function animate(t) {
      raf = requestAnimationFrame(animate);
      const elapsed = (t - start) / 1000 * params.timeSpeed;
      if (!pausedRef.current) uniforms.time.value = elapsed;

      // Keyboard move
      const speed = 5.0 * 0.016;
      const move = new THREE.Vector3();
      if (keyState["KeyW"]) move.z -= speed;
      if (keyState["KeyS"]) move.z += speed;
      if (keyState["KeyA"]) move.x -= speed;
      if (keyState["KeyD"]) move.x += speed;
      if (keyState["KeyQ"]) move.y += speed;
      if (keyState["KeyE"]) move.y -= speed;
      if (move.lengthSq() > 0) {
        attractorRef.current.add(move);
      }

      // keep attractor on ground (y=0)
      attractorRef.current.y = 0;
      marker.position.copy(attractorRef.current);

      // update shader uniforms
      uniforms.attractor.value.copy(attractorRef.current);
      uniforms.strength.value = params.strength;
      uniforms.falloff.value = params.falloff;
      uniforms.mode.value = params.mode === 'attractor' ? 0 : (params.mode === 'repeller' ? 1 : 2);
      uniforms.pointSize.value = params.pointSize;

      controls.update();
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(animate);

    // Cleanup
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      renderer.domElement.removeEventListener("mousemove", onMouseMove);
      mountRef.current.removeChild(renderer.domElement);
      geometry.dispose();
      material.dispose();
    };
  }, [params.size]); // recreate when size changes (heavy op)

  // --- UI handlers (simple HTML overlay) ---
  return (
    <div className="w-full h-screen bg-black relative" style={{ fontFamily: 'Inter, sans-serif' }}>
      <div ref={mountRef} className="w-full h-full" />

      <div className="absolute top-4 left-4 bg-black/60 text-white p-3 rounded-md backdrop-blur-sm max-w-xs">
        <h3 className="font-semibold">Particle Field — Controles</h3>
        <div className="text-sm mt-2">Modo:</div>
        <select value={params.mode} onChange={(e) => setParams(p => ({ ...p, mode: e.target.value }))} className="w-full mt-1 p-1 bg-white/5">
          <option value="attractor">Attractor</option>
          <option value="repeller">Repeller</option>
          <option value="wave">Wave</option>
        </select>

        <div className="mt-2 text-sm">Fuerza: {params.strength.toFixed(2)}</div>
        <input type="range" min="0" max="8" step="0.01" value={params.strength}
          onChange={(e) => setParams(p => ({ ...p, strength: parseFloat(e.target.value) }))} />

        <div className="mt-1 text-sm">Caída: {params.falloff.toFixed(2)}</div>
        <input type="range" min="0.5" max="4.0" step="0.01" value={params.falloff}
          onChange={(e) => setParams(p => ({ ...p, falloff: parseFloat(e.target.value) }))} />

        <div className="mt-1 text-sm">Tamaño puntos: {params.pointSize.toFixed(1)}</div>
        <input type="range" min="1" max="10" step="0.1" value={params.pointSize}
          onChange={(e) => setParams(p => ({ ...p, pointSize: parseFloat(e.target.value) }))} />

        <div className="mt-1 text-sm">Velocidad tiempo: {params.timeSpeed.toFixed(2)}</div>
        <input type="range" min="0" max="4" step="0.01" value={params.timeSpeed}
          onChange={(e) => setParams(p => ({ ...p, timeSpeed: parseFloat(e.target.value) }))} />

        <div className="mt-3 text-xs text-gray-300">WASD mover, Q/E subir-bajar, click izquierdo para posicionar attractor en el plano. Space para pausar tiempo.</div>
      </div>

      <div style={{position:'absolute', right:12, bottom:12, color:'#fff', fontSize:12, background:'rgba(0,0,0,0.4)', padding:8, borderRadius:6}}>
        <div>Attractor pos: x {(Math.round(attractorRef.current.x*100)/100).toFixed(2)} z {(Math.round(attractorRef.current.z*100)/100).toFixed(2)}</div>
      </div>
    </div>
  );
}
