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
};

type ScrewEntry = {
  pinId: string;
  socketId: string;
  body: Matter.Body;
  mesh: THREE.Group;
  ringMesh: THREE.Mesh;
  constraints: Matter.Constraint[];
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
  return { geometry, material };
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
      screw.mesh.position.set(targetSocket.x, -targetSocket.y, 38);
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
      screw.mesh.position.z = isSelected ? 46 : 38;
      screw.ringMesh.visible = isSelected;
    }
  }, [pins, clearedPieceIds, selectedPinId, puzzle, onPieceFall, onSocketDrop, attachScrewToSocket, detachScrewFromSocket]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = canvas?.parentElement;
    if (!canvas || !wrapper) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x21160f);

    const camera = new THREE.OrthographicCamera(0, LOGICAL_WIDTH, 0, -LOGICAL_HEIGHT, -200, 200);
    camera.position.set(0, 0, 100);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);

    const ambient = new THREE.AmbientLight(0xfff1d6, 0.78);
    const keyLight = new THREE.DirectionalLight(0xffe6b8, 1.3);
    keyLight.position.set(160, 120, 180);
    const rimLight = new THREE.DirectionalLight(0xc99c5c, 0.55);
    rimLight.position.set(-140, -180, 90);
    scene.add(ambient, keyLight, rimLight);

    const boardGeo = new THREE.BoxGeometry(LOGICAL_WIDTH - 16, LOGICAL_HEIGHT - 16, 6);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x4b3022, roughness: 0.88, metalness: 0.04 });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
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
    const nextSocketMeshes: THREE.Mesh[] = [];
    for (const socket of puzzle.sockets) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 0.6, metalness: 0.3 });
      const mesh = new THREE.Mesh(socketGeo, mat);
      mesh.position.set(socket.x, -socket.y, -12);
      scene.add(mesh);

      const hitMesh = new THREE.Mesh(hitTargetGeo, hitTargetMat);
      hitMesh.position.set(socket.x, -socket.y, -10);
      hitMesh.userData = { socketId: socket.id, visualMesh: mesh };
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
      const baseColor = new THREE.Color(piece.color);
      const layerShade = 0.88 + piece.layer * 0.08;
      baseColor.multiplyScalar(layerShade);
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.45,
        metalness: 0.08,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(piece.x, -piece.y, piece.layer * 10);
      mesh.rotation.z = -piece.angle;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 28),
        new THREE.LineBasicMaterial({ color: 0xe6c896, transparent: true, opacity: 0.28 })
      );
      mesh.add(edges);
      for (const hole of piece.holeLocalOffsets) {
        const grommet = new THREE.Mesh(grommetAssets.geometry, grommetAssets.material);
        grommet.position.set(hole.x, -hole.y, 0);
        mesh.add(grommet);
      }
      scene.add(mesh);
      nextPlanks.set(piece.id, { piece, body, mesh, cleared: false });
    });
    planksRef.current = nextPlanks;

    const screwHeadGeo = new THREE.CylinderGeometry(SCREW_HEAD_RADIUS, SCREW_HEAD_RADIUS, 4, 24);
    screwHeadGeo.rotateX(Math.PI / 2);
    const screwMat = new THREE.MeshStandardMaterial({ color: 0xd4a557, metalness: 0.85, roughness: 0.25 });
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
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = 2.5;
      ring.visible = pin.id === selectedRef.current;
      group.add(head, ring);
      group.position.set(socket.x, -socket.y, pin.id === selectedRef.current ? 46 : 38);
      scene.add(group);

      const entry: ScrewEntry = {
        pinId: pin.id,
        socketId: socket.id,
        body,
        mesh: group,
        ringMesh: ring,
        constraints: [],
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

      const occupied = new Set(pinsRef.current.map((pin) => pin.socketId));
      const hasSelection = selectedRef.current !== null;
      for (const mesh of socketMeshesRef.current) {
        const socketId = mesh.userData.socketId as string;
        const visualMesh = (mesh.userData.visualMesh as THREE.Mesh | undefined) ?? mesh;
        const pulseStart = blockedPulseRef.current.get(socketId);
        const mat = visualMesh.material as THREE.MeshStandardMaterial;
        if (pulseStart !== undefined && now - pulseStart < 350) {
          mat.color.setHex(0xb83b3b);
          mat.emissive.setHex(0x3a0e0e);
        } else {
          blockedPulseRef.current.delete(socketId);
          const socket = puzzleRef.current.sockets.find((s) => s.id === socketId);
          const isValidTarget =
            hasSelection && socket !== undefined && !occupied.has(socketId) && !isSocketBlocked(socket);
          if (isValidTarget) {
            mat.color.setHex(0xf0d69d);
            mat.emissive.setHex(0x6e4f1d);
          } else {
            mat.color.setHex(0x17120e);
            mat.emissive.setHex(0x000000);
          }
        }
      }

      const flight = flightRef.current;
      if (flight) {
        const screw = screwsRef.current.get(flight.pinId);
        const t = Math.min(1, (now - flight.startedAt) / flight.durationMs);
        const currPos = {
          x: flight.fromSocket.x + (flight.toSocket.x - flight.fromSocket.x) * t,
          y: flight.fromSocket.y + (flight.toSocket.y - flight.fromSocket.y) * t,
        };
        if (t < 1) {
          flight.prevPos = currPos;
          if (screw) {
            screw.mesh.position.set(currPos.x, -currPos.y, 44);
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
              screw.mesh.position.set(flight.fromSocket.x, -flight.fromSocket.y, 38);
              screw.ringMesh.visible = false;
            }
            blockedPulseRef.current.set(flight.toSocket.id, now);
            sound.play('deadlock');
          } else {
            console.info('[LastHook] committing onSocketDrop', {
              pinId: flight.pinId,
              toSocketId: flight.toSocket.id,
            });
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
    const camera = cameraRef.current;
    if (!canvas || !camera) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(socketMeshesRef.current, false);
    const hitSocketId = hits[0]?.object.userData.socketId as string | undefined;
    if (!hitSocketId) return;

    const active = new Set(puzzle.pieces.filter((piece) => !clearedPieceIds.includes(piece.id)).map((piece) => piece.id));
    const pin = pins.find(
      (candidate) =>
        candidate.socketId === hitSocketId &&
        candidate.pieceIds.some((pieceId) => active.has(pieceId))
    );
    if (flightRef.current) return;
    if (pin) {
      console.info('[LastHook] screw selected', { pinId: pin.id, socketId: pin.socketId });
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
          durationMs: 180,
          prevPos: { x: fromSocket.x, y: fromSocket.y },
        };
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
