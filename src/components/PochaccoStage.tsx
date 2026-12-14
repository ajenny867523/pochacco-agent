import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PochaccoMood, ThemePreset } from '../types';

interface PochaccoStageProps {
  mood: PochaccoMood;
  defaultPose: 'sit' | 'stand';
  theme?: ThemePreset;
  height?: number;
  onPoke?: () => void;
  compact?: boolean;
}

const THEME_STAGE_COLORS: Record<ThemePreset, { shadow: number; halo: number; rim: number; hemiGround: number }> = {
  coral: { shadow: 0xd99b91, halo: 0xe46b64, rim: 0xffd2cc, hemiGround: 0xffe4d6 },
  cream: { shadow: 0xc9a88a, halo: 0xc98a5b, rim: 0xf5dfca, hemiGround: 0xf6e7d8 },
  sakura: { shadow: 0xdc9bb6, halo: 0xe47ea4, rim: 0xffd6e7, hemiGround: 0xfce1ec },
  sky: { shadow: 0x8fb8e2, halo: 0x5d9be0, rim: 0xcce5ff, hemiGround: 0xdceeff },
};

interface PoseParts {
  container: THREE.Group;
  leftEar: THREE.Group;
  rightEar: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  tail: THREE.Group;
  loaded: boolean;
}

function makePoseContainer(): PoseParts {
  const container = new THREE.Group();
  const leftEar = new THREE.Group();
  const rightEar = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const tail = new THREE.Group();
  container.add(leftEar, rightEar, leftArm, rightArm, leftLeg, rightLeg, tail);
  return {
    container,
    leftEar,
    rightEar,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    tail,
    loaded: false,
  };
}

export const PochaccoStage: React.FC<PochaccoStageProps> = ({
  mood,
  defaultPose,
  theme = 'coral',
  height = 175,
  onPoke,
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef<PochaccoMood>(mood);
  const defaultPoseRef = useRef<'sit' | 'stand'>(defaultPose);
  const themeRef = useRef<ThemePreset>(theme);
  const pokeTimerRef = useRef<number>(0);
  const pokeAnimRef = useRef<'jump' | 'wave'>('jump');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    defaultPoseRef.current = defaultPose;
  }, [defaultPose]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    const width = container.clientWidth || 240;
    const h = container.clientHeight || height;

    const camera = new THREE.PerspectiveCamera(31, width / h, 0.1, 40);
    camera.position.set(0, compact ? 0.98 : 1.02, compact ? 4.05 : 3.9);
    camera.lookAt(0, 0.72, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // Warm studio lighting that keeps Pochacco's white fur soft and bright
    const hemiLight = new THREE.HemisphereLight(0xfffaf5, 0xffe4d6, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(2.5, 4.2, 4.0);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffd2cc, 0.75);
    rimLight.position.set(-3.0, 2.2, -2.5);
    scene.add(rimLight);

    // Compact soft shadow disc under Pochacco so it never touches the tab buttons below
    const shadowGeo = new THREE.CircleGeometry(0.54, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0xd99b91,
      transparent: true,
      opacity: 0.2,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    scene.add(shadowDisc);

    // Compact glowing ring when reminding or thinking
    const haloGeo = new THREE.RingGeometry(0.56, 0.67, 40);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xe46b64,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const haloRing = new THREE.Mesh(haloGeo, haloMat);
    haloRing.rotation.x = -Math.PI / 2;
    haloRing.position.y = 0.03;
    scene.add(haloRing);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const standPose = makePoseContainer();
    const sitPose = makePoseContainer();
    rootGroup.add(standPose.container, sitPose.container);

    const loader = new GLTFLoader();
    const BLENDER_SCALE = 0.78;
    let mounted = true;
    let loadCount = 0;

    const loadPose = (url: string, pose: PoseParts, isSit: boolean) => {
      loader.load(
        url,
        (gltf) => {
          if (!mounted) return;
          const model = gltf.scene;
          // Disable frustum culling on small reparented meshes (like Pochacco's black ears!) so they NEVER vanish!
          model.traverse((child) => {
            child.frustumCulled = false;
          });

          // Temporarily reset rootGroup transform to identity while rigging pivots
          // so async GLB load never bakes a mid-animation rotation offset into ear/arm pivots!
          const savedPos = rootGroup.position.clone();
          const savedRot = rootGroup.rotation.clone();
          rootGroup.position.set(0, 0, 0);
          rootGroup.rotation.set(0, 0, 0);
          rootGroup.updateMatrixWorld(true);

          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          model.scale.setScalar(BLENDER_SCALE);
          model.position.y = -box.min.y * BLENDER_SCALE;

          pose.container.add(model);
          pose.container.updateMatrixWorld(true);

          const byName = (name: string) => model.getObjectByName(name);
          const worldPosOf = (name: string, fallback: THREE.Vector3) => {
            const obj = byName(name);
            if (!obj) return fallback;
            const v = new THREE.Vector3();
            obj.getWorldPosition(v);
            return v;
          };
          const reparent = (pivot: THREE.Group, pivotWorld: THREE.Vector3, names: string[]) => {
            const localPos = pose.container.worldToLocal(pivotWorld.clone());
            pivot.position.copy(localPos);
            pose.container.updateMatrixWorld(true);
            for (const n of names) {
              const obj = byName(n);
              if (obj) pivot.attach(obj);
            }
          };

          reparent(pose.leftEar, worldPosOf('Pochacco_Ear_L', new THREE.Vector3(0.4, 1.4, 0)), [
            'Pochacco_Ear_L',
          ]);
          reparent(pose.rightEar, worldPosOf('Pochacco_Ear_R', new THREE.Vector3(-0.4, 1.4, 0)), [
            'Pochacco_Ear_R',
          ]);
          reparent(
            pose.leftArm,
            worldPosOf('Pochacco_Shirt_Sleeve_L', new THREE.Vector3(0.25, 0.65, 0)),
            ['Pochacco_Shirt_Sleeve_L', 'Pochacco_Arm_L']
          );
          reparent(
            pose.rightArm,
            worldPosOf('Pochacco_Shirt_Sleeve_R', new THREE.Vector3(-0.25, 0.65, 0)),
            ['Pochacco_Shirt_Sleeve_R', 'Pochacco_Arm_R']
          );

          const legL = worldPosOf('Pochacco_Leg_L', new THREE.Vector3(0.18, 0.2, 0));
          const legR = worldPosOf('Pochacco_Leg_R', new THREE.Vector3(-0.18, 0.2, 0));
          if (isSit) {
            legL.y += 0.14;
            legL.z -= 0.1;
            legR.y += 0.14;
            legR.z -= 0.1;
            reparent(pose.leftLeg, legL, [
              'Pochacco_Leg_L',
              'Pochacco_PawPad_Main_L',
              'Pochacco_PawPad_Toe1_L',
              'Pochacco_PawPad_Toe2_L',
              'Pochacco_PawPad_Toe3_L',
            ]);
            reparent(pose.rightLeg, legR, [
              'Pochacco_Leg_R',
              'Pochacco_PawPad_Main_R',
              'Pochacco_PawPad_Toe1_R',
              'Pochacco_PawPad_Toe2_R',
              'Pochacco_PawPad_Toe3_R',
            ]);
          } else {
            legL.y += 0.12 * BLENDER_SCALE;
            legR.y += 0.12 * BLENDER_SCALE;
            reparent(pose.leftLeg, legL, ['Pochacco_Leg_L']);
            reparent(pose.rightLeg, legR, ['Pochacco_Leg_R']);
          }

          const tailPos = worldPosOf('Pochacco_Tail', new THREE.Vector3(0, 0.25, -0.3));
          tailPos.z += 0.08;
          reparent(pose.tail, tailPos, ['Pochacco_Tail']);

          // Restore rootGroup live animation transform cleanly after rigging!
          rootGroup.position.copy(savedPos);
          rootGroup.rotation.copy(savedRot);
          rootGroup.updateMatrixWorld(true);

          pose.loaded = true;
          loadCount++;
          if (loadCount >= 1) setLoaded(true);
        },
        undefined,
        (err) => {
          console.error('Failed to load Pochacco GLB:', err);
        }
      );
    };

    loadPose('./assets/pochacco-stand.glb', standPose, false);
    loadPose('./assets/pochacco-sit.glb', sitPose, true);

    // Subtle pointer tilt for tactile interaction
    let pointerYaw = 0;
    let isDragging = false;
    let lastX = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      pointerYaw = THREE.MathUtils.clamp(pointerYaw + dx * 0.012, -0.95, 0.95);
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 240;
      const nh = container.clientHeight || height;
      camera.aspect = w / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(w, nh);
    });
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;
    let overlayVisible = true;

    const prevVisHandler = window.__onPochaccoOverlayVisible;
    window.__onPochaccoOverlayVisible = (vis: boolean) => {
      overlayVisible = vis;
      prevVisHandler?.(vis);
    };

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden || !overlayVisible) {
        clock.getDelta();
        return;
      }
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      if (pokeTimerRef.current > 0) {
        pokeTimerRef.current = Math.max(0, pokeTimerRef.current - dt);
      }

      const activeMood = pokeTimerRef.current > 0 ? 'happy' : moodRef.current;
      const useStand =
        activeMood === 'thinking' ||
        activeMood === 'happy' ||
        activeMood === 'reminding' ||
        defaultPoseRef.current === 'stand';

      standPose.container.visible = useStand && standPose.loaded;
      sitPose.container.visible = !useStand && sitPose.loaded;
      // Fallback if only one loaded so far
      if (useStand && !standPose.loaded && sitPose.loaded) {
        sitPose.container.visible = true;
      } else if (!useStand && !sitPose.loaded && standPose.loaded) {
        standPose.container.visible = true;
      }

      const activePose = standPose.container.visible ? standPose : sitPose;

      // Gently spring yaw back toward center when not dragging
      if (!isDragging) {
        pointerYaw = THREE.MathUtils.lerp(pointerYaw, 0, dt * 2.5);
      }

      const palette = THEME_STAGE_COLORS[themeRef.current] || THEME_STAGE_COLORS.coral;
      shadowMat.color.setHex(palette.shadow);
      rimLight.color.setHex(palette.rim);
      hemiLight.groundColor.setHex(palette.hemiGround);

      if (activeMood === 'idle') {
        rootGroup.position.y = Math.sin(t * 2.2) * 0.025;
        rootGroup.rotation.y = pointerYaw + Math.sin(t * 0.85) * 0.1;
        rootGroup.rotation.z = Math.sin(t * 1.1) * 0.03;
        // Strictly outward-only cute ear perk (NEVER negative inward into head!)
        const earIdle = Math.abs(Math.sin(t * 1.7)) * 0.08;
        activePose.leftEar.rotation.z = earIdle;
        activePose.rightEar.rotation.z = -earIdle;
        activePose.leftArm.rotation.z = Math.sin(t * 2.2) * 0.05;
        activePose.rightArm.rotation.z = -Math.sin(t * 2.2) * 0.05;
        activePose.leftArm.rotation.x = 0;
        activePose.rightArm.rotation.x = 0;
        activePose.tail.rotation.y = Math.sin(t * 5.2) * 0.22;
        haloMat.opacity = THREE.MathUtils.lerp(haloMat.opacity, 0, dt * 5);
      } else if (activeMood === 'thinking') {
        rootGroup.position.y = Math.abs(Math.sin(t * 4.0)) * 0.07;
        rootGroup.rotation.y = pointerYaw + Math.sin(t * 2.1) * 0.22;
        rootGroup.rotation.z = Math.sin(t * 3.0) * 0.08;
        const earThink = 0.08 + Math.abs(Math.sin(t * 6.0)) * 0.12;
        activePose.leftEar.rotation.z = earThink;
        activePose.rightEar.rotation.z = -earThink;
        activePose.leftArm.rotation.z = 0.2 + Math.sin(t * 4.5) * 0.12;
        activePose.rightArm.rotation.z = -0.2 - Math.sin(t * 4.5) * 0.12;
        activePose.tail.rotation.y = Math.sin(t * 9.0) * 0.32;
        haloMat.color.setHex(palette.halo);
        haloMat.opacity = 0.35 + Math.sin(t * 5.0) * 0.18;
        haloRing.scale.setScalar(1 + Math.sin(t * 4.0) * 0.07);
      } else if (activeMood === 'happy') {
        if (pokeTimerRef.current > 0 && pokeAnimRef.current === 'wave') {
          // Animation 2: Cute single-arm high wave + high perked ears + playful head tilt!
          rootGroup.position.y = THREE.MathUtils.lerp(
            rootGroup.position.y,
            Math.abs(Math.sin(t * 4.2)) * 0.045,
            dt * 10
          );
          rootGroup.rotation.y = pointerYaw + Math.sin(t * 2.2) * 0.14;
          rootGroup.rotation.z = THREE.MathUtils.lerp(
            rootGroup.rotation.z,
            -0.09 + Math.sin(t * 3.5) * 0.035,
            dt * 10
          );
          const earPerkHigh = 0.44 + Math.abs(Math.sin(t * 7.5)) * 0.16;
          activePose.leftEar.rotation.z = THREE.MathUtils.lerp(
            activePose.leftEar.rotation.z,
            earPerkHigh,
            dt * 12
          );
          activePose.rightEar.rotation.z = THREE.MathUtils.lerp(
            activePose.rightEar.rotation.z,
            -earPerkHigh,
            dt * 12
          );
          // Raise one arm high and wave side-to-side while other arm rests gently
          activePose.leftArm.rotation.z = THREE.MathUtils.lerp(
            activePose.leftArm.rotation.z,
            2.15 + Math.sin(t * 13.0) * 0.42,
            dt * 14
          );
          activePose.rightArm.rotation.z = THREE.MathUtils.lerp(
            activePose.rightArm.rotation.z,
            -0.16 + Math.sin(t * 3.2) * 0.06,
            dt * 12
          );
          activePose.tail.rotation.y = Math.sin(t * 15.0) * 0.48;
        } else {
          // Animation 1: Cheerful bounce jump + double-arm happy wave!
          rootGroup.position.y = Math.abs(Math.sin(t * 7.2)) * 0.15;
          rootGroup.rotation.y = pointerYaw + Math.sin(t * 3.5) * 0.16;
          rootGroup.rotation.z = Math.sin(t * 6.0) * 0.06;
          const earHappy = 0.12 + Math.abs(Math.sin(t * 8.0)) * 0.16;
          activePose.leftEar.rotation.z = earHappy;
          activePose.rightEar.rotation.z = -earHappy;
          activePose.leftArm.rotation.z = 0.85 + Math.sin(t * 11.0) * 0.35;
          activePose.rightArm.rotation.z = -0.85 - Math.sin(t * 11.0) * 0.35;
          activePose.tail.rotation.y = Math.sin(t * 14.0) * 0.45;
        }
        haloMat.color.setHex(palette.halo);
        haloMat.opacity = THREE.MathUtils.lerp(haloMat.opacity, 0.25, dt * 6);
        haloRing.scale.setScalar(1.0 + Math.sin(t * 5.5) * 0.05);
      } else {
        // reminding
        rootGroup.position.y = Math.abs(Math.sin(t * 9.0)) * 0.2;
        rootGroup.rotation.y = pointerYaw + Math.sin(t * 4.5) * 0.22;
        rootGroup.rotation.z = Math.sin(t * 8.0) * 0.09;
        const earRemind = 0.12 + Math.abs(Math.sin(t * 10.0)) * 0.18;
        activePose.leftEar.rotation.z = earRemind;
        activePose.rightEar.rotation.z = -earRemind;
        activePose.leftArm.rotation.z = 1.05 + Math.sin(t * 14.0) * 0.35;
        activePose.rightArm.rotation.z = -1.05 - Math.sin(t * 14.0) * 0.35;
        activePose.tail.rotation.y = Math.sin(t * 16.0) * 0.5;
        haloMat.color.setHex(palette.halo);
        haloMat.opacity = 0.5 + Math.sin(t * 9.0) * 0.3;
        haloRing.scale.setScalar(1.06 + Math.sin(t * 8.0) * 0.12);
      }

      const shadowScale = Math.max(0.7, 1 - rootGroup.position.y * 1.4);
      shadowDisc.scale.setScalar(shadowScale);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      mounted = false;
      window.__onPochaccoOverlayVisible = prevVisHandler;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [height, compact]);

  const handleClick = () => {
    // Randomly choose between cheerful jump vs. single-arm high wave with perked ears!
    pokeAnimRef.current = Math.random() < 0.5 ? 'wave' : 'jump';
    pokeTimerRef.current = 2.4;
    onPoke?.();
  };

  return (
    <div
      className="pochacco-stage-wrap"
      style={{ height }}
      onClick={handleClick}
      title="點一下跟帕恰狗打招呼，或左右滑動轉轉看"
    >
      <div ref={mountRef} className="pochacco-canvas-host" />
      {!loaded && (
        <div className="pochacco-loading-fallback">
          <img src="./assets/pochacco-avatar.png" alt="帕恰狗" className="pochacco-fallback-img" />
        </div>
      )}
    </div>
  );
};
