import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import * as THREE from 'three';
import Matter from 'matter-js';
import type { PinState, Puzzle, PuzzlePiece, PuzzleSocket } from '../../shared/types';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../../shared/puzzleGenerator';
import {
  CURVED_LENS_X_FACTOR,
  CURVED_LENS_Y_FACTOR,
  getStraightCornerRadius,
  GROMMET_OUTER_RADIUS,
  GROMMET_RING_WIDTH,
  isSocketObstructed,
  SCREW_HEAD_RADIUS,
  type PlankCollider,
} from '../../shared/screwCollision';
import { sound } from '../utils/sound';

type Props = {
  puzzle: Puzzle;
  pins: PinState[];
  clearedPieceIds: string[];
  selectedPinId: string | null;
  deadlocked: boolean;
  onPinSelect: (pinId: string) => void;
  onSocketDrop: (socketId: string) => void;
  onPieceFall: (pieceId: string) => void;
  onDeadlockChange: (deadlocked: boolean) => void;
};

const SCREW_CATEGORY = 0x0002;
const PLANK_CATEGORY = 0x0004;
const PLANK_COLLISION_MASK = PLANK_CATEGORY | SCREW_CATEGORY;
const SNAP_TOLERANCE = 15;
const PLANK_DEPTH = 8;
const WOOD_TONES = [0xe2b878, 0xc58a57, 0x9c6946, 0xf0d09b, 0x81583e] as const;
const SCREW_REST_Z = 52;
const SCREW_SELECTED_Z = 66;
const SCREW_SELECTED_TILT = 0.66;
const getPlankCategoryBit = (index: number): number => (1 << ((index % 29) + 2)) >>> 0;

type PlankEntry = {
  piece: PuzzlePiece;
  body: Matter.Body;
  mesh: THREE.Mesh;
  cleared: boolean;
};

type ScrewFlight = {
  pinId: string;
  fromSocket: PuzzleSocket;
  toSocket: PuzzleSocket;
  startedAt: number;
  durationMs: number;
  prevPos: { x: number; y: number };
  startRotation: number;
};

type ScrewEntry = {
  pinId: string;
  socketId: string;
  body: Matter.Body;
  mesh: THREE.Group;
  ringMesh: THREE.Mesh;
  constraints: Matter.Constraint[];
  unscrewStartedAt: number | null;
  unscrewStartZ: number;
  unscrewStartRotation: number;
  lockingStartedAt: number | null;
  lockingStartZ: number;
  lockingStartRotation: number;
};

const createPhillipsRecessGeometry = (): THREE.ShapeGeometry => {
  const halfArm = 2.65;
  const halfWidth = 0.62;
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth, -halfArm);
  shape.lineTo(halfWidth, -halfArm);
  shape.lineTo(halfWidth, -halfWidth);
  shape.lineTo(halfArm, -halfWidth);
  shape.lineTo(halfArm, halfWidth);
  shape.lineTo(halfWidth, halfWidth);
  shape.lineTo(halfWidth, halfArm);
  shape.lineTo(-halfWidth, halfArm);
  shape.lineTo(-halfWidth, halfWidth);
  shape.lineTo(-halfArm, halfWidth);
  shape.lineTo(-halfArm, -halfWidth);
  shape.lineTo(-halfWidth, -halfWidth);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
};

const createGrommetAssets = (outerRadius: number, ringWidth: number, depth: number) => {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, Math.max(1, outerRadius - ringWidth), 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depth + 1,
    bevelEnabled: true,
    bevelSize: 0.6,
    bevelThickness: 0.6,
    bevelSegments: 2,
    curveSegments: 24,
  });
  geometry.translate(0, 0, -(depth + 1) / 2);
  const material = new THREE.MeshStandardMaterial({
    color: 0xd4a557,
    metalness: 0.85,
    roughness: 0.25,
  });
  const flangeGeometry = new THREE.RingGeometry(outerRadius - 0.1, outerRadius + 1.7, 32);
  const flangeMaterial = new THREE.MeshStandardMaterial({
    color: 0x815a3b,
    roughness: 0.78,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  return { geometry, material, flangeGeometry, flangeMaterial };
};

const createWoodGrainTextures = (): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } => {
  const width = 512;
  const height = 128;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorContext = colorCanvas.getContext('2d');
  if (colorContext) {
    const base = colorContext.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, '#eadcc7');
    base.addColorStop(0.5, '#c9b18e');
    base.addColorStop(1, '#e4d1b2');
    colorContext.fillStyle = base;
    colorContext.fillRect(0, 0, width, height);

    for (let line = 0; line < 88; line += 1) {
      const y = line * 1.46;
      const phase = line * 1.37;
      colorContext.beginPath();
      colorContext.moveTo(0, y);
      for (let x = 16; x <= width; x += 16) {
        const progress = (x / width) * Math.PI * 2;
        const grainY = y + Math.sin(progress * 3 + phase) * 1.1 + Math.sin(progress * 8 + phase * 0.57) * 0.55;
        colorContext.lineTo(x, grainY);
      }
      colorContext.strokeStyle = line % 11 === 0
        ? 'rgba(255, 246, 224, 0.27)'
        : line % 5 === 0
          ? 'rgba(84, 49, 27, 0.15)'
          : 'rgba(255, 246, 224, 0.12)';
      colorContext.lineWidth = line % 11 === 0 ? 1.45 : line % 5 === 0 ? 0.9 : 0.65;
      colorContext.stroke();
    }

    const knots: Array<[number, number]> = [[118, 36], [372, 94]];
    for (const [centerX, centerY] of knots) {
      for (let ring = 0; ring < 5; ring += 1) {
        colorContext.beginPath();
        colorContext.ellipse(centerX, centerY, 3 + ring * 3.2, 1.5 + ring * 1.15, 0.025, 0, Math.PI * 2);
        colorContext.strokeStyle = `rgba(75, 42, 22, ${0.13 - ring * 0.018})`;
        colorContext.lineWidth = 0.8;
        colorContext.stroke();
      }
    }
  }

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpContext = bumpCanvas.getContext('2d');
  if (bumpContext) {
    bumpContext.fillStyle = '#808080';
    bumpContext.fillRect(0, 0, width, height);
    for (let line = 0; line < 92; line += 1) {
      const y = line * 1.4;
      const phase = line * 1.61;
      bumpContext.beginPath();
      bumpContext.moveTo(0, y);
      for (let x = 16; x <= width; x += 16) {
        const progress = (x / width) * Math.PI * 2;
        bumpContext.lineTo(x, y + Math.sin(progress * 3 + phase) * 1.05 + Math.sin(progress * 9 + phase) * 0.5);
      }
      bumpContext.strokeStyle = line % 8 === 0 ? '#5e5e5e' : '#717171';
      bumpContext.lineWidth = line % 8 === 0 ? 1.25 : 0.6;
      bumpContext.stroke();
    }
  }

  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(1 / 220, 1 / 32);

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.copy(color.repeat);
  return { color, bump };
};

const createOakBoardTexture = (): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  if (context) {
    const base = context.createLinearGradient(0, 0, 512, 384);
    base.addColorStop(0, '#ead4ad');
    base.addColorStop(0.48, '#dfc392');
    base.addColorStop(1, '#d1b27d');
    context.fillStyle = base;
    context.fillRect(0, 0, canvas.width, canvas.height);

    for (let line = 0; line < 72; line += 1) {
      const y = line * 5.4;
      const phase = line * 0.73;
      context.beginPath();
      context.moveTo(0, y);
      for (let x = 24; x <= canvas.width; x += 24) {
        const swell = Math.sin((x / canvas.width) * Math.PI * 2 + phase) * 1.8;
        context.lineTo(x, y + swell + Math.sin((x / 97) + phase) * 0.55);
      }
      context.strokeStyle = line % 9 === 0
        ? 'rgba(255, 247, 225, 0.24)'
        : line % 3 === 0
          ? 'rgba(112, 73, 38, 0.095)'
          : 'rgba(255, 248, 228, 0.10)';
      context.lineWidth = line % 9 === 0 ? 1.7 : 0.9;
      context.stroke();
    }

    const knots: Array<[number, number]> = [[104, 88], [372, 278]];
    for (const [x, y] of knots) {
      for (let ring = 0; ring < 4; ring += 1) {
        context.beginPath();
        context.ellipse(x, y, 8 + ring * 5, 3 + ring * 2.3, 0.04, 0, Math.PI * 2);
        context.strokeStyle = `rgba(126, 83, 45, ${0.12 - ring * 0.02})`;
        context.lineWidth = 1;
        context.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const createPlankGeometry = (piece: PuzzlePiece, depth: number): THREE.ExtrudeGeometry => {
  const w = piece.length;
  const h = piece.width;
  const shape = new THREE.Shape();

  if (piece.shape === 'STRAIGHT') {
    const r = getStraightCornerRadius(h);
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  } else {
    shape.moveTo(-w / 2, 0);
    shape.bezierCurveTo(
      -w * CURVED_LENS_X_FACTOR,
      -h * CURVED_LENS_Y_FACTOR,
      w * CURVED_LENS_X_FACTOR,
      -h * CURVED_LENS_Y_FACTOR,
      w / 2,
      0
    );
    shape.bezierCurveTo(
      w * CURVED_LENS_X_FACTOR,
      h * CURVED_LENS_Y_FACTOR,
      -w * CURVED_LENS_X_FACTOR,
      h * CURVED_LENS_Y_FACTOR,
      -w / 2,
      0
    );
  }

  for (const hole of piece.holeLocalOffsets) {
    const holePath = new THREE.Path();
    holePath.absarc(hole.x, -hole.y, GROMMET_OUTER_RADIUS, 0, Math.PI * 2, true);
    shape.holes.push(holePath);
  }

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 1.5,
    bevelThickness: 1.5,
    bevelSegments: 2,
    curveSegments: 24,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
};

export const PuzzleCanvas = ({
  puzzle, pins, clearedPieceIds, selectedPinId, deadlocked, onPinSelect, onSocketDrop, onPieceFall,
  onDeadlockChange,
}: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Matter.Engine | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const planksRef = useRef(new Map<string, PlankEntry>());
  const screwsRef = useRef(new Map<string, ScrewEntry>());
  const socketMeshesRef = useRef<THREE.Mesh[]>([]);
  const blockedPulseRef = useRef<Map<string, number>>(new Map());
  const flightRef = useRef<ScrewFlight | null>(null);
  const onSocketDropRef = useRef(onSocketDrop);
  const pinsRef = useRef(pins);
  const clearedRef = useRef(clearedPieceIds);
  const selectedRef = useRef(selectedPinId);
  const puzzleRef = useRef(puzzle);
  const onFallRef = useRef(onPieceFall);

  const isSocketBlocked = useCallback((socket: PuzzleSocket): boolean => {
    const activePlanks: PlankCollider[] = [];
    for (const entry of planksRef.current.values()) {
      if (entry.cleared) continue;
      activePlanks.push({
        id: entry.piece.id,
        shape: entry.piece.shape,
        x: entry.body.position.x,
        y: entry.body.position.y,
        angle: entry.body.angle,
        length: entry.piece.length,
        width: entry.piece.width,
        layer: entry.piece.layer,
        holeLocalOffsets: entry.piece.holeLocalOffsets,
      });
    }
    return isSocketObstructed(socket, activePlanks);
  }, []);

  const syncPlankStaticStates = useCallback((engine: Matter.Engine) => {
    const activePlanks = [...planksRef.current.values()].filter((plank) => !plank.cleared);
    let allPlankBits = 0;
    for (const plank of activePlanks) {
      allPlankBits |= plank.body.collisionFilter.category ?? 0;
    }

    const constraintsByBody = new Map<Matter.Body, Matter.Constraint[]>();
    for (const c of engine.world.constraints) {
      if (!c.bodyB) continue;
      const list = constraintsByBody.get(c.bodyB) ?? [];
      list.push(c);
      constraintsByBody.set(c.bodyB, list);
    }

    for (const plank of activePlanks) {
      const pinConstraints = constraintsByBody.get(plank.body) ?? [];
      const pinCount = pinConstraints.length;
      if (pinCount >= 2) {
        if (!plank.body.isStatic) {
          Matter.Body.setStatic(plank.body, true);
        }
      } else {
        if (plank.body.isStatic) {
          Matter.Body.setStatic(plank.body, false);
        }
        Matter.Sleeping.set(plank.body, false);
      }

      let mask = allPlankBits | SCREW_CATEGORY;
      if (pinCount >= 1) {
        for (const other of activePlanks) {
          if (other === plank) continue;
          const otherConstraints = constraintsByBody.get(other.body) ?? [];
          const sharesPin = pinConstraints.some((ca) =>
            otherConstraints.some(
              (cb) =>
                ca.pointA &&
                cb.pointA &&
                Math.hypot(ca.pointA.x - cb.pointA.x, ca.pointA.y - cb.pointA.y) <= 4
            )
          );
          const overlapsNow = Matter.Query.collides(plank.body, [other.body]).length > 0;
          if (sharesPin || overlapsNow) {
            mask &= ~(other.body.collisionFilter.category ?? 0);
          }
        }
      }
      plank.body.collisionFilter.mask = mask >>> 0;
    }
  }, []);

  const detachScrewFromSocket = useCallback((screw: ScrewEntry, engine: Matter.Engine) => {
    const beforeCount = engine.world.constraints.length;
    for (const constraint of screw.constraints) {
      Matter.Composite.remove(engine.world, constraint);
    }
    screw.constraints = [];
    screw.body.collisionFilter.mask = 0;
    syncPlankStaticStates(engine);
    console.info('[LastHook] detachScrewFromSocket', {
      pinId: screw.pinId,
      fromSocketId: screw.socketId,
      constraintsBefore: beforeCount,
      constraintsAfterDetach: engine.world.constraints.length,
    });
  }, [syncPlankStaticStates]);

  const attachScrewToSocket = useCallback(
    (screw: ScrewEntry, targetSocket: PuzzleSocket, engine: Matter.Engine) => {
      const beforeCount = engine.world.constraints.length;
      screw.socketId = targetSocket.id;
      const arrivalZ = screw.lockingStartedAt === null ? SCREW_REST_Z : screw.mesh.position.z;
      screw.mesh.position.set(targetSocket.x, -targetSocket.y, arrivalZ);
      Matter.Body.setPosition(screw.body, { x: targetSocket.x, y: targetSocket.y });
      screw.body.collisionFilter.mask = PLANK_CATEGORY;

      for (const plank of planksRef.current.values()) {
        if (plank.cleared) continue;
        const cos = Math.cos(plank.body.angle);
        const sin = Math.sin(plank.body.angle);
        for (const offset of plank.piece.holeLocalOffsets) {
          const wx = plank.body.position.x + offset.x * cos - offset.y * sin;
          const wy = plank.body.position.y + offset.x * sin + offset.y * cos;
          if (Math.hypot(wx - targetSocket.x, wy - targetSocket.y) <= SNAP_TOLERANCE) {
            const constraint = Matter.Constraint.create({
              pointA: { x: targetSocket.x, y: targetSocket.y },
              bodyB: plank.body,
              pointB: {
                x: targetSocket.x - plank.body.position.x,
                y: targetSocket.y - plank.body.position.y,
              },
              stiffness: 1,
              length: 0,
            });
            Matter.Composite.add(engine.world, constraint);
            screw.constraints.push(constraint);
            break;
          }
        }
      }
      syncPlankStaticStates(engine);
      console.info('[LastHook] attachScrewToSocket', {
        pinId: screw.pinId,
        targetSocketId: targetSocket.id,
        constraintsBefore: beforeCount,
        constraintsAfterAttach: engine.world.constraints.length,
      });
    },
    [syncPlankStaticStates]
  );

  useLayoutEffect(() => {
    pinsRef.current = pins;
    clearedRef.current = clearedPieceIds;
    selectedRef.current = selectedPinId;
    puzzleRef.current = puzzle;
    onFallRef.current = onPieceFall;
    onSocketDropRef.current = onSocketDrop;

    const engine = engineRef.current;
    if (!engine) return;

    for (const pin of pins) {
      const screw = screwsRef.current.get(pin.id);
      if (!screw) continue;
      if (screw.socketId !== pin.socketId) {
        const targetSocket = puzzle.sockets.find((s) => s.id === pin.socketId);
        if (targetSocket) {
          detachScrewFromSocket(screw, engine);
          attachScrewToSocket(screw, targetSocket, engine);
        }
      }
      const isSelected = pin.id === selectedPinId;
      screw.ringMesh.visible = isSelected;
    }
  }, [pins, clearedPieceIds, selectedPinId, puzzle, onPieceFall, onSocketDrop, attachScrewToSocket, detachScrewFromSocket]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = canvas?.parentElement;
    if (!canvas || !wrapper) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb79060);

    const camera = new THREE.OrthographicCamera(0, LOGICAL_WIDTH, 0, -LOGICAL_HEIGHT, -200, 200);
    camera.position.set(0, 0, 100);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    const { color: woodGrainTexture, bump: woodBumpTexture } = createWoodGrainTextures();
    const boardTexture = createOakBoardTexture();
    const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    woodGrainTexture.anisotropy = maxAnisotropy;
    woodBumpTexture.anisotropy = maxAnisotropy;
    boardTexture.anisotropy = maxAnisotropy;
    const layerShades = [0.78, 0.88, 0.99, 1.09];
    const woodMaterials = layerShades.flatMap((shade) => WOOD_TONES.map((tone) =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(tone).multiplyScalar(shade),
        map: woodGrainTexture,
        bumpMap: woodBumpTexture,
        bumpScale: 0.16,
        roughness: 0.72,
        metalness: 0.01,
      })
    ));
    const edgeMaterials = layerShades.flatMap((shade) => WOOD_TONES.map((tone) =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(tone).multiplyScalar(shade * 0.42),
        roughness: 0.86,
        metalness: 0.01,
      })
    ));

    const ambient = new THREE.AmbientLight(0xfff4df, 0.92);
    const keyLight = new THREE.DirectionalLight(0xffedcf, 1.25);
    keyLight.position.set(160, 120, 180);
    const rimLight = new THREE.DirectionalLight(0xfff1d8, 0.68);
    rimLight.position.set(-140, -180, 90);
    scene.add(ambient, keyLight, rimLight);

    const boardGeo = new THREE.BoxGeometry(LOGICAL_WIDTH - 16, LOGICAL_HEIGHT - 16, 6);
    const boardMat = new THREE.MeshStandardMaterial({ map: boardTexture, roughness: 0.9, metalness: 0 });
    const boardEdgeMat = new THREE.MeshStandardMaterial({ color: 0x9a7046, roughness: 0.82, metalness: 0 });
    const boardMesh = new THREE.Mesh(boardGeo, [boardEdgeMat, boardEdgeMat, boardEdgeMat, boardEdgeMat, boardMat, boardEdgeMat]);
    boardMesh.position.set(LOGICAL_WIDTH / 2, -LOGICAL_HEIGHT / 2, -16);
    scene.add(boardMesh);

    const engine = Matter.Engine.create({ enableSleeping: false });
    engine.gravity.x = 0;
    engine.gravity.y = 1;
    engineRef.current = engine;

    const socketGeo = new THREE.CylinderGeometry(8, 8, 2, 24);
    socketGeo.rotateX(Math.PI / 2);
    const hitTargetGeo = new THREE.CylinderGeometry(22, 22, 4, 24);
    hitTargetGeo.rotateX(Math.PI / 2);
    const hitTargetMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const targetGlowGeo = new THREE.RingGeometry(9, 11.2, 40);
    const targetRippleGeo = new THREE.RingGeometry(12, 13.6, 40);
    const targetGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffd875,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });
    const targetRippleMat = new THREE.MeshBasicMaterial({
      color: 0xffedaf,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });
    const nextSocketMeshes: THREE.Mesh[] = [];
    for (const socket of puzzle.sockets) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 0.6, metalness: 0.3 });
      const mesh = new THREE.Mesh(socketGeo, mat);
      mesh.position.set(socket.x, -socket.y, -12);
      scene.add(mesh);

      const glow = new THREE.Mesh(targetGlowGeo, targetGlowMat);
      glow.position.set(socket.x, -socket.y, 42.2);
      glow.visible = false;
      scene.add(glow);
      const ripple = new THREE.Mesh(targetRippleGeo, targetRippleMat);
      ripple.position.set(socket.x, -socket.y, 42.4);
      ripple.visible = false;
      scene.add(ripple);

      const hitMesh = new THREE.Mesh(hitTargetGeo, hitTargetMat);
      hitMesh.position.set(socket.x, -socket.y, -10);
      hitMesh.userData = { socketId: socket.id, visualMesh: mesh, glowMesh: glow, rippleMesh: ripple };
      scene.add(hitMesh);
      nextSocketMeshes.push(hitMesh);
    }
    socketMeshesRef.current = nextSocketMeshes;

    const grommetAssets = createGrommetAssets(GROMMET_OUTER_RADIUS, GROMMET_RING_WIDTH, PLANK_DEPTH);
    const nextPlanks = new Map<string, PlankEntry>();
    puzzle.pieces.forEach((piece, index) => {
      if (clearedRef.current.includes(piece.id)) return;
      const category = getPlankCategoryBit(index);
      const body = Matter.Bodies.rectangle(piece.x, piece.y, piece.length, piece.width, {
        angle: piece.angle,
        density: 0.002,
        frictionAir: 0.02,
        collisionFilter: {
          group: 0,
          category,
          mask: PLANK_COLLISION_MASK,
        },
      });
      Matter.Composite.add(engine.world, body);

      const geo = createPlankGeometry(piece, PLANK_DEPTH);
      const colorSeed = Number.parseInt(piece.color.replace('#', ''), 16);
      const toneIndex = Number.isFinite(colorSeed) ? colorSeed % WOOD_TONES.length : 1;
      const layerIndex = Math.max(0, Math.min(layerShades.length - 1, Math.floor(piece.layer)));
      const materialIndex = layerIndex * WOOD_TONES.length + toneIndex;
      const mat = woodMaterials[materialIndex];
      const edgeMaterial = edgeMaterials[materialIndex];
      if (!mat || !edgeMaterial) return;

      const plankNumber = Number.parseInt(piece.id.replace('piece-', ''), 10) || index;
      const uv = geo.getAttribute('uv');
      const uOffset = ((plankNumber * 37) % 101) / 101 / woodGrainTexture.repeat.x;
      const vOffset = ((plankNumber * 19) % 53) / 53 / woodGrainTexture.repeat.y;
      for (let vertex = 0; vertex < uv.count; vertex += 1) {
        uv.setXY(vertex, uv.getX(vertex) + uOffset, uv.getY(vertex) + vOffset);
      }
      uv.needsUpdate = true;

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(piece.x, -piece.y, piece.layer * 10);
      mesh.rotation.z = -piece.angle;
      const edgeUnderlay = new THREE.Mesh(geo, edgeMaterial);
      edgeUnderlay.scale.set(1.018, 1.16, 1);
      edgeUnderlay.position.z = -1;
      mesh.add(edgeUnderlay);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 28),
        new THREE.LineBasicMaterial({ color: 0xffefcf, transparent: true, opacity: 0.46 })
      );
      mesh.add(edges);
      for (const hole of piece.holeLocalOffsets) {
        const flange = new THREE.Mesh(grommetAssets.flangeGeometry, grommetAssets.flangeMaterial);
        flange.position.set(hole.x, -hole.y, PLANK_DEPTH / 2 + 0.04);
        mesh.add(flange);
        const grommet = new THREE.Mesh(grommetAssets.geometry, grommetAssets.material);
        grommet.position.set(hole.x, -hole.y, 0);
        mesh.add(grommet);
      }
      scene.add(mesh);
      nextPlanks.set(piece.id, { piece, body, mesh, cleared: false });
    });
    planksRef.current = nextPlanks;

    const screwHeadGeo = new THREE.CylinderGeometry(SCREW_HEAD_RADIUS + 0.7, SCREW_HEAD_RADIUS + 0.3, 3.8, 32);
    screwHeadGeo.rotateX(Math.PI / 2);
    const screwCrownGeo = new THREE.CylinderGeometry(5.9, 6.45, 0.85, 32);
    screwCrownGeo.rotateX(Math.PI / 2);
    const screwRimGeo = new THREE.TorusGeometry(5.78, 0.42, 8, 32);
    const screwShaftGeo = new THREE.CylinderGeometry(1.7, 2, 13, 16);
    screwShaftGeo.rotateX(Math.PI / 2);
    const screwThreadGeo = new THREE.TorusGeometry(2.05, 0.38, 6, 18);
    const screwPhillipsGeo = createPhillipsRecessGeometry();
    const screwMat = new THREE.MeshStandardMaterial({ color: 0xc9cbd0, metalness: 0.58, roughness: 0.3 });
    const screwTopMat = new THREE.MeshStandardMaterial({ color: 0xf0e0bd, metalness: 0.62, roughness: 0.26 });
    const screwThreadMat = new THREE.MeshStandardMaterial({ color: 0x9299a1, metalness: 0.56, roughness: 0.34 });
    const screwRecessMat = new THREE.MeshStandardMaterial({ color: 0x352a1e, metalness: 0.42, roughness: 0.62, side: THREE.DoubleSide });
    const screwRimMat = new THREE.MeshStandardMaterial({ color: 0xffefca, metalness: 0.56, roughness: 0.24 });
    const ringGeo = new THREE.RingGeometry(9, 12, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe39e, side: THREE.DoubleSide });

    const nextScrews = new Map<string, ScrewEntry>();
    for (const pin of pinsRef.current) {
      const socket = puzzle.sockets.find((s) => s.id === pin.socketId);
      if (!socket) continue;
      const body = Matter.Bodies.circle(socket.x, socket.y, 10, {
        isStatic: true,
        isSensor: true,
        collisionFilter: {
          category: SCREW_CATEGORY,
          mask: PLANK_CATEGORY,
        },
      });
      Matter.Composite.add(engine.world, body);

      const group = new THREE.Group();
      const head = new THREE.Mesh(screwHeadGeo, screwMat);
      const crown = new THREE.Mesh(screwCrownGeo, screwTopMat);
      crown.position.z = 1.85;
      const rim = new THREE.Mesh(screwRimGeo, screwRimMat);
      rim.position.z = 2.02;
      const recess = new THREE.Mesh(screwPhillipsGeo, screwRecessMat);
      recess.position.z = 2.29;
      const shaft = new THREE.Mesh(screwShaftGeo, screwThreadMat);
      shaft.position.z = -7.4;
      const threads = new THREE.Group();
      for (let threadIndex = 0; threadIndex < 5; threadIndex += 1) {
        const thread = new THREE.Mesh(screwThreadGeo, screwTopMat);
        thread.position.z = -3.5 - threadIndex * 2.1;
        threads.add(thread);
      }
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = 2.5;
      ring.visible = pin.id === selectedRef.current;
      group.add(shaft, threads, head, crown, rim, recess, ring);
      group.position.set(socket.x, -socket.y, pin.id === selectedRef.current ? SCREW_SELECTED_Z : SCREW_REST_Z);
      scene.add(group);

      const entry: ScrewEntry = {
        pinId: pin.id,
        socketId: socket.id,
        body,
        mesh: group,
        ringMesh: ring,
        constraints: [],
        unscrewStartedAt: null,
        unscrewStartZ: SCREW_REST_Z,
        unscrewStartRotation: 0,
        lockingStartedAt: null,
        lockingStartZ: SCREW_REST_Z,
        lockingStartRotation: 0,
      };
      attachScrewToSocket(entry, socket, engine);
      nextScrews.set(pin.id, entry);
    }
    screwsRef.current = nextScrews;

    const resize = () => {
      const style = window.getComputedStyle(wrapper);
      const containerWidth = wrapper.clientWidth -
        (Number.parseFloat(style.paddingLeft) || 0) -
        (Number.parseFloat(style.paddingRight) || 0);
      const containerHeight = wrapper.clientHeight -
        (Number.parseFloat(style.paddingTop) || 0) -
        (Number.parseFloat(style.paddingBottom) || 0);
      const scale = Math.min(containerWidth / LOGICAL_WIDTH, containerHeight / LOGICAL_HEIGHT);
      const cssW = Math.max(1, Math.floor(LOGICAL_WIDTH * scale));
      const cssH = Math.max(1, Math.floor(LOGICAL_HEIGHT * scale));
      canvas.style.position = 'absolute';
      canvas.style.left = '50%';
      canvas.style.top = '50%';
      canvas.style.transform = 'translate(-50%, -50%)';
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      renderer.setSize(cssW, cssH, false);
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrapper);

    let frame = 0;
    const fixedDelta = 1000 / 60;
    const animate = () => {
      Matter.Engine.update(engine, fixedDelta);
      const now = performance.now();

      for (const plank of planksRef.current.values()) {
        if (plank.cleared) continue;
        plank.mesh.position.set(plank.body.position.x, -plank.body.position.y, plank.piece.layer * 10);
        plank.mesh.rotation.z = -plank.body.angle;

        if (plank.body.position.y > 460) {
          plank.cleared = true;
          sound.play('clear');
          Matter.Composite.remove(engine.world, plank.body);
          scene.remove(plank.mesh);
          onFallRef.current(plank.piece.id);
        }
      }

      const flyingPinId = flightRef.current?.pinId;
      for (const screw of screwsRef.current.values()) {
        if (screw.pinId === flyingPinId) continue;
        if (screw.unscrewStartedAt !== null) {
          const progress = Math.min(1, (now - screw.unscrewStartedAt) / 520);
          const eased = 1 - Math.pow(1 - progress, 3);
          screw.mesh.position.z = screw.unscrewStartZ + (SCREW_SELECTED_Z - screw.unscrewStartZ) * eased;
          screw.mesh.rotation.z = screw.unscrewStartRotation + Math.PI * 4 * eased;
          screw.mesh.rotation.x = SCREW_SELECTED_TILT * eased;
          if (progress >= 1) {
            screw.unscrewStartedAt = null;
            screw.mesh.position.z = SCREW_SELECTED_Z;
            screw.mesh.rotation.z = screw.unscrewStartRotation + Math.PI * 4;
            screw.mesh.rotation.x = SCREW_SELECTED_TILT;
          }
        } else if (screw.lockingStartedAt !== null) {
          const progress = Math.min(1, (now - screw.lockingStartedAt) / 300);
          const eased = progress * progress * (3 - 2 * progress);
          screw.mesh.position.z = screw.lockingStartZ + (SCREW_REST_Z - screw.lockingStartZ) * eased;
          screw.mesh.rotation.z = screw.lockingStartRotation - Math.PI * 3 * eased;
          screw.mesh.rotation.x = SCREW_SELECTED_TILT * (1 - eased);
          if (progress >= 1) {
            screw.lockingStartedAt = null;
            screw.mesh.position.z = SCREW_REST_Z;
            screw.mesh.rotation.set(0, 0, 0);
          }
        } else if (selectedRef.current === screw.pinId) {
          screw.mesh.position.z = SCREW_SELECTED_Z;
          screw.mesh.rotation.x = SCREW_SELECTED_TILT;
        } else {
          screw.mesh.position.z = SCREW_REST_Z;
          screw.mesh.rotation.set(0, 0, 0);
        }
      }

      const occupied = new Set(pinsRef.current.map((pin) => pin.socketId));
      const hasSelection = selectedRef.current !== null;
      for (const mesh of socketMeshesRef.current) {
        const socketId = mesh.userData.socketId as string;
        const visualMesh = (mesh.userData.visualMesh as THREE.Mesh | undefined) ?? mesh;
        const glowMesh = mesh.userData.glowMesh as THREE.Mesh | undefined;
        const rippleMesh = mesh.userData.rippleMesh as THREE.Mesh | undefined;
        const pulseStart = blockedPulseRef.current.get(socketId);
        const mat = visualMesh.material as THREE.MeshStandardMaterial;
        if (pulseStart !== undefined && now - pulseStart < 350) {
          mat.color.setHex(0xb83b3b);
          mat.emissive.setHex(0x3a0e0e);
          if (glowMesh) glowMesh.visible = false;
          if (rippleMesh) rippleMesh.visible = false;
        } else {
          blockedPulseRef.current.delete(socketId);
          const socket = puzzleRef.current.sockets.find((s) => s.id === socketId);
          const isValidTarget =
            hasSelection && socket !== undefined && !occupied.has(socketId) && !isSocketBlocked(socket);
          if (isValidTarget) {
            const pulse = (Math.sin(now * 0.012) + 1) / 2;
            mat.color.setHex(0xf4d78e);
            mat.emissive.setHex(0xb3771d);
            mat.emissiveIntensity = 0.35 + pulse * 0.6;
            if (glowMesh) {
              glowMesh.visible = true;
              glowMesh.material = targetGlowMat;
              targetGlowMat.opacity = 0.22 + pulse * 0.38;
              glowMesh.scale.setScalar(0.94 + pulse * 0.12);
            }
            if (rippleMesh) {
              rippleMesh.visible = true;
              rippleMesh.material = targetRippleMat;
              targetRippleMat.opacity = 0.09 + pulse * 0.2;
              rippleMesh.scale.setScalar(1.02 + pulse * 0.16);
            }
          } else {
            mat.color.setHex(0x17120e);
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 1;
            if (glowMesh) glowMesh.visible = false;
            if (rippleMesh) rippleMesh.visible = false;
          }
        }
      }

      const flight = flightRef.current;
      if (flight) {
        const screw = screwsRef.current.get(flight.pinId);
        const t = Math.min(1, (now - flight.startedAt) / flight.durationMs);
        const eased = t * t * (3 - 2 * t);
        const currPos = {
          x: flight.fromSocket.x + (flight.toSocket.x - flight.fromSocket.x) * eased,
          y: flight.fromSocket.y + (flight.toSocket.y - flight.fromSocket.y) * eased,
        };
        if (t < 1) {
          flight.prevPos = currPos;
          if (screw) {
            screw.mesh.position.set(currPos.x, -currPos.y, SCREW_SELECTED_Z + Math.sin(Math.PI * t) * 16);
            screw.mesh.rotation.set(SCREW_SELECTED_TILT + Math.sin(Math.PI * t) * 0.14, 0, flight.startRotation + Math.PI * 3 * eased);
          }
          console.info('[LastHook] flight progress', {
            pinId: flight.pinId,
            t: Number(t.toFixed(2)),
            pos: currPos,
          });
        } else {
          const activePlanks: PlankCollider[] = [];
          for (const entry of planksRef.current.values()) {
            if (entry.cleared) continue;
            activePlanks.push({
              id: entry.piece.id,
              shape: entry.piece.shape,
              x: entry.body.position.x,
              y: entry.body.position.y,
              angle: entry.body.angle,
              length: entry.piece.length,
              width: entry.piece.width,
              layer: entry.piece.layer,
              holeLocalOffsets: entry.piece.holeLocalOffsets,
            });
          }
          const arrivalObstructed = isSocketObstructed(flight.toSocket, activePlanks);
          console.info('[LastHook] flight arrival validation', {
            pinId: flight.pinId,
            toSocketId: flight.toSocket.id,
            arrivalObstructed,
          });
          flightRef.current = null;
          if (arrivalObstructed) {
            console.info('[LastHook] flight cancelled at arrival: destination obstructed', {
              pinId: flight.pinId,
              toSocketId: flight.toSocket.id,
            });
            if (screw) {
              screw.unscrewStartedAt = null;
              screw.lockingStartedAt = null;
              screw.mesh.position.set(flight.fromSocket.x, -flight.fromSocket.y, SCREW_SELECTED_Z);
              screw.mesh.rotation.set(SCREW_SELECTED_TILT, 0, flight.startRotation);
              screw.ringMesh.visible = false;
            }
            blockedPulseRef.current.set(flight.toSocket.id, now);
            sound.play('deadlock');
          } else {
            console.info('[LastHook] committing onSocketDrop', {
              pinId: flight.pinId,
              toSocketId: flight.toSocket.id,
            });
            if (screw) {
              screw.mesh.position.set(flight.toSocket.x, -flight.toSocket.y, SCREW_SELECTED_Z);
              screw.lockingStartedAt = now;
              screw.lockingStartZ = screw.mesh.position.z;
              screw.lockingStartRotation = screw.mesh.rotation.z;
            }
            sound.play('lock');
            onSocketDropRef.current(flight.toSocket.id);
          }
        }
      }

      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      Matter.Engine.clear(engine);
      renderer.dispose();
      boardTexture.dispose();
      boardMat.dispose();
      boardEdgeMat.dispose();
      targetGlowGeo.dispose();
      targetRippleGeo.dispose();
      targetGlowMat.dispose();
      targetRippleMat.dispose();
      grommetAssets.geometry.dispose();
      grommetAssets.material.dispose();
      grommetAssets.flangeGeometry.dispose();
      grommetAssets.flangeMaterial.dispose();
      woodMaterials.forEach((material) => material.dispose());
      edgeMaterials.forEach((material) => material.dispose());
      woodGrainTexture.dispose();
      woodBumpTexture.dispose();
      screwHeadGeo.dispose();
      screwCrownGeo.dispose();
      screwRimGeo.dispose();
      screwShaftGeo.dispose();
      screwThreadGeo.dispose();
      screwPhillipsGeo.dispose();
      screwMat.dispose();
      screwTopMat.dispose();
      screwThreadMat.dispose();
      screwRecessMat.dispose();
      screwRimMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      engineRef.current = null;
      planksRef.current.clear();
      screwsRef.current.clear();
      socketMeshesRef.current = [];
    };
  }, [puzzle, attachScrewToSocket]);

  useEffect(() => {
    const activeIds = new Set(puzzle.pieces.filter((piece) => !clearedPieceIds.includes(piece.id)).map((piece) => piece.id));
    const activePins = pins.filter((pin) => pin.pieceIds.some((pieceId) => activeIds.has(pieceId)));
    if (activePins.length === 0) {
      onDeadlockChange(false);
      return;
    }
    const occupied = new Set(pins.map((pin) => pin.socketId));
    const hasMovablePin = activePins.some((pin) =>
      puzzle.sockets.some((socket) => socket.id === pin.socketId)
    );
    const hasOpenDestination = puzzle.sockets.some(
      (socket) => !occupied.has(socket.id) && !isSocketBlocked(socket)
    );
    onDeadlockChange(!hasMovablePin || !hasOpenDestination);
  }, [pins, puzzle, clearedPieceIds, isSocketBlocked, onDeadlockChange]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const pointerX = ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    const pointerY = ((event.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;

    const HIT_RADIUS = 16;
    const TIE_EPSILON = 0.5;

    const sorted = puzzle.sockets
      .map((socket) => ({
        socket,
        distance: Math.hypot(socket.x - pointerX, socket.y - pointerY),
      }))
      .sort((a, b) => a.distance - b.distance);

    const closest = sorted[0];
    const secondClosest = sorted[1];
    if (!closest || closest.distance > HIT_RADIUS) return;
    if (secondClosest && secondClosest.distance - closest.distance <= TIE_EPSILON) return;

    const hitSocketId = closest.socket.id;

    const active = new Set(puzzle.pieces.filter((piece) => !clearedPieceIds.includes(piece.id)).map((piece) => piece.id));
    const pin = pins.find(
      (candidate) =>
        candidate.socketId === hitSocketId &&
        (candidate.pieceIds.length === 0 || candidate.pieceIds.some((pieceId) => active.has(pieceId)))
    );
    if (flightRef.current) return;
    if (pin) {
      console.info('[LastHook] screw selected', { pinId: pin.id, socketId: pin.socketId });
      const screw = screwsRef.current.get(pin.id);
      if (screw) {
        screw.unscrewStartedAt = performance.now();
        screw.unscrewStartZ = screw.mesh.position.z;
        screw.unscrewStartRotation = screw.mesh.rotation.z;
        screw.lockingStartedAt = null;
      }
      onPinSelect(pin.id);
      sound.play('lift');
      return;
    }

    if (selectedPinId) {
      const occupied = new Set(pins.map((candidate) => candidate.socketId));
      const targetSocket = puzzle.sockets.find((s) => s.id === hitSocketId && !occupied.has(s.id));
      console.info('[LastHook] destination clicked', {
        hitSocketId,
        occupied: occupied.has(hitSocketId),
      });
      if (!targetSocket) {
        console.info('[LastHook] destination rejected: socket occupied or missing', { hitSocketId });
        return;
      }
      const selectedPin = pins.find((p) => p.id === selectedPinId);
      const fromSocket = selectedPin
        ? puzzle.sockets.find((s) => s.id === selectedPin.socketId)
        : undefined;
      if (!selectedPin || !fromSocket) {
        console.info('[LastHook] destination rejected: missing selectedPin or fromSocket', {
          selectedPinId,
        });
        return;
      }
      if (isSocketBlocked(targetSocket)) {
        console.info('[LastHook] destination rejected: socket obstructed by solid plank', {
          targetSocketId: targetSocket.id,
        });
        blockedPulseRef.current.set(targetSocket.id, performance.now());
        sound.play('deadlock');
      } else {
        console.info('[LastHook] flight start', {
          pinId: selectedPin.id,
          fromSocketId: fromSocket.id,
          toSocketId: targetSocket.id,
        });
        flightRef.current = {
          pinId: selectedPin.id,
          fromSocket,
          toSocket: targetSocket,
          startedAt: performance.now(),
          durationMs: 360,
          prevPos: { x: fromSocket.x, y: fromSocket.y },
          startRotation: screwsRef.current.get(selectedPin.id)?.mesh.rotation.z ?? 0,
        };
        const screw = screwsRef.current.get(selectedPin.id);
        if (screw) screw.unscrewStartedAt = null;
      }
    }
  };

  return (
    <div className="canvas-frame">
      <canvas aria-label={`${puzzle.title} puzzle board. Tap a brass pin, then an open socket.`} className="puzzle-canvas" onPointerDown={onPointerDown} ref={canvasRef} />
      {deadlocked && <div className="board-jam">Board Jammed <span>— Undo or Retry</span></div>}
      <div className="canvas-stamp"><span>LH</span><small>NO. {puzzle.dateKey.replaceAll('-', '')}</small></div>
    </div>
  );
};
