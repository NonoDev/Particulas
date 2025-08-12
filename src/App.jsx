import React, { useRef, useEffect, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

export default function ParticleField() {
  const mountRef = useRef(null);
  const attractorRef = useRef(new THREE.Vector3(0, 0, 0));
  const pausedRef = useRef(false);

  const [params, setParams] = useState({
    size: 150, // NxN grid
    spacing: 0.25,
    pointSize: 1.8,
    timeSpeed: 1,
    strength: 2.5,
    falloff: 1.6,
    mode: "attractor", // not usado pero mantenido
  });

  const [baseColor, setBaseColor] = useState("#00ffff");

  // Convierte HEX a HSL
  function hexToHSL(hex) {
    let r = 0,
      g = 0,
      b = 0;
    if (hex.length === 4) {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    } else if (hex.length === 7) {
      r = parseInt(hex[1] + hex[2], 16);
      g = parseInt(hex[3] + hex[4], 16);
      b = parseInt(hex[5] + hex[6], 16);
    }
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b);
    let h = 0,
      s = 0,
      l = (max + min) / 2;

    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        case b:
          h = (r - g) / d + 4;
          break;
      }
      h /= 6;
    }
    return { h, s, l };
  }

  // Convierte HSL a Vector3 RGB
  function hslToRgb(h, s, l) {
    let r, g, b;

    if (s === 0) {
      r = g = b = l; // achromatic
    } else {
      function hue2rgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      }

      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }

    return new THREE.Vector3(r, g, b);
  }

  useEffect(() => {
    if (!mountRef.current) return;

    let width = mountRef.current.clientWidth;
    let height = mountRef.current.clientHeight;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#0a0a0a", 0.002);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
    camera.position.set(0, 6, 12);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setClearColor("#0a0a0a");
    mountRef.current.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
    scene.add(ambientLight);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.6);
    dirLight.position.set(5, 10, 7);
    scene.add(dirLight);

    // Construir partículas
    const N = params.size;
    const spacing = params.spacing;
    const numPoints = N * N;

    const positions = new Float32Array(numPoints * 3);
    const uvs = new Float32Array(numPoints * 2);
    let idx = 0;
    for (let ix = 0; ix < N; ix++) {
      for (let iz = 0; iz < N; iz++) {
        positions[idx * 3] = (ix - N / 2) * spacing;
        positions[idx * 3 + 1] = 0;
        positions[idx * 3 + 2] = (iz - N / 2) * spacing;

        uvs[idx * 2] = ix / (N - 1);
        uvs[idx * 2 + 1] = iz / (N - 1);
        idx++;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));

    // Color base a gradiente
    const baseHSL = hexToHSL(baseColor);
    const colorStart = hslToRgb(baseHSL.h, baseHSL.s, baseHSL.l);
    const colorEnd = hslToRgb((baseHSL.h + 0.15) % 1, baseHSL.s, Math.min(baseHSL.l + 0.15, 1));

    const vertexShader = `
      uniform float time;
      uniform float strength;
      uniform float falloff;
      uniform vec3 attractor;
      uniform float pointSize;
      varying float vHeight;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0,0.0));
        float c = hash(i + vec2(0.0,1.0));
        float d = hash(i + vec2(1.0,1.0));
        vec2 u = f*f*(3.0-2.0*f);
        return mix(a,b,u.x) + (c - a)*u.y*(1.0 - u.x) + (d - b)*u.x*u.y;
      }

      void main() {
        vUv = uv;
        vec3 pos = position;
        vec2 p = vec2(pos.x, pos.z);
        vec2 a = vec2(attractor.x, attractor.z);
        float d = distance(p, a);
        float f = strength * exp(-pow(d, falloff));
        pos.y += f;
        pos.y += 0.05 * noise(p * 10.0 + time * 0.4);
        vHeight = pos.y;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = pointSize * (300.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `;

    const fragmentShader = `
      varying float vHeight;
      varying vec2 vUv;

      uniform vec3 colorStart;
      uniform vec3 colorEnd;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;

        float brightness = smoothstep(0.5, 0.0, r);
        float t = clamp(vUv.x, 0.0, 1.0);
        vec3 color = mix(colorStart, colorEnd, t);
        color *= mix(0.7, 1.2, smoothstep(0.0, 1.0, vHeight));
        gl_FragColor = vec4(color * brightness, brightness);
      }
    `;

    const uniforms = {
      time: { value: 0 },
      strength: { value: params.strength },
      falloff: { value: params.falloff },
      attractor: { value: attractorRef.current },
      pointSize: { value: params.pointSize },
      colorStart: { value: colorStart },
      colorEnd: { value: colorEnd },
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

    // Plano invisible para raycast y referencia
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    plane.rotation.x = -Math.PI / 2;
    scene.add(plane);

    // Marcador attractor (eliminado el punto central que molestaba)

    // Raycaster para mouse (inactivo para mover attractor)
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    // Redimensionar
    function onResize() {
      width = mountRef.current.clientWidth;
      height = mountRef.current.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    }
    window.addEventListener("resize", onResize);

    // Control teclado WASD + QE para mover attractor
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

    // Animación
    let start = performance.now();
    let raf;
    function animate(t) {
      raf = requestAnimationFrame(animate);
      if (!pausedRef.current) uniforms.time.value = ((t - start) / 1000) * params.timeSpeed;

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
      attractorRef.current.y = 0; // mantener plano
      uniforms.attractor.value.copy(attractorRef.current);
      uniforms.strength.value = params.strength;
      uniforms.falloff.value = params.falloff;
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
      mountRef.current.removeChild(renderer.domElement);
      geometry.dispose();
      material.dispose();
      controls.dispose();
    };
  }, [baseColor, params]);

  return (
    <>
      <div
        ref={mountRef}
        style={{ width: "100vw", height: "100vh", background: "linear-gradient(135deg, #000010, #001030)" }}
      />
      <div
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          maxWidth: 320,
          background: "rgba(0,0,0,0.6)",
          padding: 14,
          borderRadius: 10,
          fontFamily: "Inter, sans-serif",
          color: "#fff",
          userSelect: "none",
          zIndex: 999,
        }}
      >
        <h3 style={{ marginBottom: 10, fontWeight: "600" }}>Particle Field — Controles</h3>

        <label style={{ display: "block", marginTop: 6 }}>Modo (solo attractor):</label>
        <select
          disabled
          value={params.mode}
          onChange={(e) => setParams((p) => ({ ...p, mode: e.target.value }))}
          style={{
            width: "100%",
            marginTop: 4,
            marginBottom: 12,
            background: "rgba(255,255,255,0.1)",
            color: "#fff",
            border: "none",
            padding: 6,
            borderRadius: 6,
            cursor: "not-allowed",
          }}
        >
          <option value="attractor">Attractor</option>
          <option value="repeller">Repeller</option>
          <option value="wave">Wave</option>
        </select>

        <label>Grid size: {params.size}</label>
        <input
          type="range"
          min="50"
          max="200"
          step="1"
          value={params.size}
          onChange={(e) => setParams((p) => ({ ...p, size: Number(e.target.value) }))}
          style={{ width: "100%", marginBottom: 8 }}
        />

        <label>Fuerza: {params.strength.toFixed(2)}</label>
        <input
          type="range"
          min="0"
          max="8"
          step="0.01"
          value={params.strength}
          onChange={(e) => setParams((p) => ({ ...p, strength: parseFloat(e.target.value) }))}
          style={{ width: "100%", marginBottom: 8 }}
        />

        <label>Caída: {params.falloff.toFixed(2)}</label>
        <input
          type="range"
          min="0.5"
          max="4.0"
          step="0.01"
          value={params.falloff}
          onChange={(e) => setParams((p) => ({ ...p, falloff: parseFloat(e.target.value) }))}
          style={{ width: "100%", marginBottom: 8 }}
        />

        <label>Tamaño puntos: {params.pointSize.toFixed(1)}</label>
        <input
          type="range"
          min="1"
          max="10"
          step="0.1"
          value={params.pointSize}
          onChange={(e) => setParams((p) => ({ ...p, pointSize: parseFloat(e.target.value) }))}
          style={{ width: "100%", marginBottom: 8 }}
        />

        <label>Velocidad tiempo: {params.timeSpeed.toFixed(2)}</label>
        <input
          type="range"
          min="0"
          max="4"
          step="0.01"
          value={params.timeSpeed}
          onChange={(e) => setParams((p) => ({ ...p, timeSpeed: parseFloat(e.target.value) }))}
          style={{ width: "100%", marginBottom: 12 }}
        />

        <label>Color base:</label>
        <input
          type="color"
          value={baseColor}
          onChange={(e) => setBaseColor(e.target.value)}
          style={{ width: "100%", height: 30, border: "none", marginBottom: 12, cursor: "pointer" }}
        />

        <div style={{ fontSize: 12, color: "#ccc" }}>
          WASD mover horizontal, Q/E subir-bajar, espacio para pausar el tiempo.
        </div>
      </div>
    </>
  );
}
