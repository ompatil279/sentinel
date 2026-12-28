"use client";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import atlas from "world-atlas/countries-110m.json";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { geoEquirectangular, geoGraticule10, geoPath } from "d3-geo";
import { offices, type Places } from "./locations";

function earth() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#03152b";
  ctx.fillRect(0, 0, 2048, 1024);
  const draw = geoPath(
    geoEquirectangular()
      .translate([1024, 512])
      .scale(1024 / Math.PI),
    ctx,
  );
  const topology = atlas as unknown as Topology;
  const countries = feature(
    topology,
    topology.objects.countries as GeometryCollection,
  );
  ctx.beginPath();
  draw(countries);
  ctx.fillStyle = "#115478";
  ctx.fill();
  ctx.strokeStyle = "#279bb3";
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.beginPath();
  draw(geoGraticule10());
  ctx.strokeStyle = "#36d7ff44";
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
function point(lat: number, lon: number, r = 1.007) {
  return new THREE.Vector3().setFromSphericalCoords(
    r,
    ((90 - lat) * Math.PI) / 180,
    ((90 + lon) * Math.PI) / 180,
  );
}
function Controls({ lost }: { lost: () => void }) {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enablePan = false;
    controls.minDistance = 1.3;
    controls.maxDistance = 5;
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
      gl.domElement.removeEventListener("webglcontextlost", lost);
    };
  }, [camera, gl, invalidate, lost]);
  return null;
}
function World({ places, heat }: { places: Places; heat: boolean }) {
  const map = useMemo(() => earth(), []);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <>
      <mesh>
        <sphereGeometry args={[1, 96, 64]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.014, 96, 64]} />
        <meshBasicMaterial
          color="#3bcbff"
          side={THREE.BackSide}
          transparent
          opacity={0.52}
        />
      </mesh>
      {Object.entries(places.counts).map(([name, count]) => (
        <group key={name} position={point(...offices[name])}>
          <mesh>
            <sphereGeometry args={[0.011, 12, 12]} />
            <meshBasicMaterial color="#fff8bd" />
          </mesh>
          {heat &&
            [1, 2, 3].map((i) => (
              <mesh key={i}>
                <sphereGeometry
                  args={[Math.min(0.04, 0.006 * Math.sqrt(count)) * i, 16, 12]}
                />
                <meshBasicMaterial
                  color={i === 1 ? "#ff5228" : "#ff9622"}
                  transparent
                  opacity={0.47 / i}
                  blending={THREE.AdditiveBlending}
                  depthWrite={false}
                />
              </mesh>
            ))}
        </group>
      ))}
      {Object.entries(places.paths).map(([path, n]) => {
        const [from, to] = path
          .split("|")
          .map((name) => point(...offices[name]));
        const mid = from
          .clone()
          .add(to)
          .normalize()
          .multiplyScalar(1.14 + from.distanceTo(to) * 0.34);
        const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
        return (
          <mesh key={path}>
            <tubeGeometry
              args={[
                curve,
                30,
                Math.min(0.007, 0.0018 * Math.sqrt(n)),
                6,
                false,
              ]}
            />
            <meshBasicMaterial color="#32f5ff" />
          </mesh>
        );
      })}
    </>
  );
}
export default function Scene({
  places,
  heat,
  onLost,
}: {
  places: Places;
  heat: boolean;
  onLost: () => void;
}) {
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 1.5]}
      camera={{ position: point(21, 78, 3), fov: 45 }}
      gl={{ antialias: true, alpha: true }}
      fallback={<p>3D view unavailable. Use the location table.</p>}
    >
      <Controls lost={onLost} />
      <World places={places} heat={heat} />
    </Canvas>
  );
}
