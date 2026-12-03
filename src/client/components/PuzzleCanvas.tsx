import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import Matter from 'matter-js';
import type { PinState, Puzzle, PuzzleSocket } from '../../shared/types';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../../shared/puzzleGenerator';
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
type Particle = { x: number; y: number; vx: number; vy: number; life: number };
type PinAnimation = { from: PuzzleSocket; to: PuzzleSocket; startedAt: number };
const HIT_RADIUS = 22;
const FALL_THRESHOLD = 420;
const BOARD_INNER_LEFT = 18;
const BOARD_INNER_TOP = 18;
const BOARD_INNER_WIDTH = LOGICAL_WIDTH - 36;
const BOARD_INNER_HEIGHT = LOGICAL_HEIGHT - 36;
const setBodyCollisionMask = (body: Matter.Body, mask: number): void => {
  body.parts.forEach((part) => {
    part.collisionFilter.mask = mask;
  });
};

const boardPoint = (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
    y: ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT,
  };
};

export const PuzzleCanvas = ({
  puzzle, pins, clearedPieceIds, selectedPinId, deadlocked, onPinSelect, onSocketDrop, onPieceFall,
  onDeadlockChange,
}: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasScaleRef = useRef({ scale: 1, dpr: 1 });
  const engineRef = useRef<Matter.Engine | null>(null);
  const pinsRef = useRef(pins);
  const clearedRef = useRef(clearedPieceIds);
  const selectedRef = useRef(selectedPinId);
  const puzzleRef = useRef(puzzle);
  const onFallRef = useRef(onPieceFall);
  const previousPinsRef = useRef(pins);
  const pinAnimationsRef = useRef(new Map<string, PinAnimation>());
  const bodiesRef = useRef(new Map<string, Matter.Body>());
  const anchorsRef = useRef(new Map<string, Matter.Constraint[]>());
  const holesRef = useRef(new Map<string, PuzzleSocket>());
  const fallenRef = useRef(new Set<string>());
  const particlesRef = useRef<Particle[]>([]);
  useLayoutEffect(() => {
    const now = performance.now();
    for (const pin of pins) {
      const previous = previousPinsRef.current.find((candidate) => candidate.id === pin.id);
      if (!previous || previous.socketId === pin.socketId) continue;
      const from = puzzle.sockets.find((socket) => socket.id === previous.socketId);
      const to = puzzle.sockets.find((socket) => socket.id === pin.socketId);
      if (from && to) pinAnimationsRef.current.set(pin.id, { from, to, startedAt: now });
    }
    previousPinsRef.current = pins;
    pinsRef.current = pins;
    clearedRef.current = clearedPieceIds;
    selectedRef.current = selectedPinId;
    puzzleRef.current = puzzle;
    onFallRef.current = onPieceFall;
  }, [pins, clearedPieceIds, selectedPinId, puzzle, onPieceFall]);

  const socketCovered = useCallback((socket: PuzzleSocket, active: Set<string>, ignore?: string) =>
    Matter.Query.point(
      puzzle.pieces
        .filter((piece) => active.has(piece.id) && piece.id !== ignore)
        .flatMap((piece) => {
          const body = bodiesRef.current.get(piece.id);
          return body ? [body] : [];
        }),
      { x: socket.x, y: socket.y }
    ).length > 0, [puzzle]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = canvas?.parentElement;
    if (!canvas || !wrapper) return;
    const engine = Matter.Engine.create({ enableSleeping: false });
    engine.gravity.x = 0;
    engine.gravity.y = 1.4;
    engine.positionIterations = 10;
    engine.velocityIterations = 8;
    engineRef.current = engine;
    bodiesRef.current = new Map();
    anchorsRef.current = new Map();
    holesRef.current = new Map(puzzle.sockets.map((socket) => [socket.id, { ...socket }]));
    fallenRef.current = new Set();
    particlesRef.current = [];

    puzzle.pieces.forEach((piece) => {
      if (clearedRef.current.includes(piece.id)) return;
      const category = 1 << (piece.layer + 1);
      const collisionFilter = { category, mask: category, group: 0 };
      const bodyOptions = {
        isStatic: false,
        density: 0.002,
        frictionAir: 0.02,
        restitution: 0.1,
        friction: 0.4,
        slop: 0.5,
        collisionFilter,
      };
      let body: Matter.Body;
      if (piece.shape === 'STRAIGHT') {
        body = Matter.Bodies.rectangle(piece.x, piece.y, piece.length, piece.width, {
          ...bodyOptions,
          angle: piece.angle,
        });
      } else {
        const parts = [-0.5, -0.25, 0, 0.25, 0.5].map((offset) =>
          Matter.Bodies.circle(piece.length * offset, 0, piece.width * 0.64, {
            ...bodyOptions,
          })
        );
        body = Matter.Body.create({ ...bodyOptions, parts });
        Matter.Body.setAngle(body, piece.angle);
        Matter.Body.setPosition(body, { x: piece.x, y: piece.y });
      }
      body.parts.forEach((part) => {
        part.collisionFilter = { ...collisionFilter };
      });
      Matter.Composite.add(engine.world, body);
      bodiesRef.current.set(piece.id, body);
    });
    const layers = new Set(puzzle.pieces.map((piece) => piece.layer));
    for (const layer of layers) {
      const category = 1 << (layer + 1);
      const wallOptions = {
        isStatic: true,
        restitution: 0.1,
        collisionFilter: { category, mask: category, group: 0 },
      };
      Matter.Composite.add(engine.world, [
        Matter.Bodies.rectangle(-20, LOGICAL_HEIGHT / 2, 40, LOGICAL_HEIGHT + 80, wallOptions),
        Matter.Bodies.rectangle(500, LOGICAL_HEIGHT / 2, 40, LOGICAL_HEIGHT + 80, wallOptions),
        Matter.Bodies.rectangle(LOGICAL_WIDTH / 2, -20, LOGICAL_WIDTH + 80, 40, wallOptions),
      ]);
    }
    const onCollision = (event: Matter.IEventCollision<Matter.Engine>) => {
      const hasImpact = event.pairs.some((pair) =>
        pair.collision.depth > 0.5 &&
        Math.hypot(
          pair.bodyA.velocity.x - pair.bodyB.velocity.x,
          pair.bodyA.velocity.y - pair.bodyB.velocity.y
        ) > 1.8
      );
      if (hasImpact) sound.playClack();
    };
    Matter.Events.on(engine, 'collisionStart', onCollision);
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
      const ratio = window.devicePixelRatio || 1;
      canvas.style.position = 'absolute';
      canvas.style.left = '50%';
      canvas.style.top = '50%';
      canvas.style.transform = 'translate(-50%, -50%)';
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.max(1, Math.floor(cssW * ratio));
      canvas.height = Math.max(1, Math.floor(cssH * ratio));
      canvasScaleRef.current = { scale, dpr: ratio };
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrapper);

    let frame = 0;
    let previousFrameTime = performance.now();
    let accumulator = 0;
    const fixedDelta = 1000 / 60;
    const draw = (timestamp: number) => {
      const dt = Math.max(0, Math.min(timestamp - previousFrameTime, 32));
      previousFrameTime = timestamp;
      accumulator = Math.min(accumulator + dt, 32);
      while (accumulator >= fixedDelta) {
        Matter.Engine.update(engine, fixedDelta);
        accumulator -= fixedDelta;
      }
      const currentCanvas = canvasRef.current;
      const currentPuzzle = puzzleRef.current;
      const ctx = currentCanvas?.getContext('2d');
      if (!currentCanvas || !ctx) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const { scale, dpr } = canvasScaleRef.current;
      ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
      const currentPins = pinsRef.current;
      const cleared = new Set(clearedRef.current);
      const activeIds = new Set(currentPuzzle.pieces.filter((piece) => !cleared.has(piece.id)).map((piece) => piece.id));

      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.save();
      ctx.fillStyle = '#21160f';
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      const wood = ctx.createLinearGradient(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      wood.addColorStop(0, '#765039');
      wood.addColorStop(0.5, '#5d3c2b');
      wood.addColorStop(1, '#3e291f');
      ctx.fillStyle = wood;
      ctx.fillRect(8, 8, LOGICAL_WIDTH - 16, LOGICAL_HEIGHT - 16);
      ctx.strokeStyle = 'rgba(230,190,126,.12)';
      ctx.lineWidth = 1;
      for (let index = 0; index < 19; index += 1) {
        const y = 18 + index * 18;
        ctx.beginPath();
        ctx.moveTo(12, y);
        ctx.bezierCurveTo(92, y - 5, 255, y + 6, 348, y - 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#c99c5c';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(12, 12, LOGICAL_WIDTH - 24, LOGICAL_HEIGHT - 24);
      ctx.strokeStyle = 'rgba(238,210,158,.45)';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(17, 17, LOGICAL_WIDTH - 34, LOGICAL_HEIGHT - 34);

      const occupied = new Set(currentPins.map((pin) => pin.socketId));
      currentPuzzle.sockets.forEach((socket) => {
        const empty = !occupied.has(socket.id);
        const target = selectedRef.current !== null && empty && !socketCovered(socket, activeIds);
        ctx.beginPath();
        ctx.arc(socket.x, socket.y, target ? 10 : 8, 0, Math.PI * 2);
        ctx.fillStyle = target ? '#f0d69d' : '#17120e';
        ctx.fill();
        ctx.lineWidth = target ? 2 : 1.8;
        ctx.strokeStyle = target ? '#fff1c8' : '#bd9354';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(socket.x, socket.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = target ? '#b97932' : '#715137';
        ctx.fill();
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(
        BOARD_INNER_LEFT,
        BOARD_INNER_TOP,
        BOARD_INNER_WIDTH,
        BOARD_INNER_HEIGHT + 40
      );
      ctx.clip();
      [...currentPuzzle.pieces].sort((a, b) => a.layer - b.layer).forEach((piece) => {
        if (cleared.has(piece.id)) return;
        const body = bodiesRef.current.get(piece.id);
        const position = body?.position ?? { x: piece.x, y: piece.y };
        ctx.save();
        ctx.translate(position.x, position.y);
        ctx.rotate(body?.angle ?? piece.angle);
        ctx.shadowColor = 'rgba(12,7,3,.7)';
        ctx.shadowBlur = 9;
        ctx.shadowOffsetY = 5;
        const width = piece.length;
        const height = piece.width;
        const firstHole = piece.holeLocalOffsets[0];
        const secondHole = piece.holeLocalOffsets[1];
        if (!firstHole || !secondHole) throw new Error(`Missing endpoint holes on plank ${piece.id}`);
        const holeSpan = Math.hypot(secondHole.x - firstHole.x, secondHole.y - firstHole.y);
        const finish = ctx.createLinearGradient(0, -height / 2, 0, height / 2);
        finish.addColorStop(0, '#f2d89e');
        finish.addColorStop(0.18, piece.color);
        finish.addColorStop(0.86, piece.color);
        finish.addColorStop(1, '#3e3025');
        ctx.fillStyle = finish;
        ctx.strokeStyle = '#d6ad70';
        ctx.lineWidth = 1.5;
        if (piece.shape === 'STRAIGHT') {
          ctx.beginPath();
          ctx.roundRect(-width / 2, -height / 2, width, height, 5);
          ctx.fill();
          ctx.stroke();
        } else if (piece.shape === 'CURVED_ARC') {
          const traceArc = () => {
            ctx.beginPath();
            ctx.moveTo(-width / 2, 0);
            ctx.lineTo(-holeSpan / 2, 0);
            ctx.arc(0, 0, holeSpan / 2, Math.PI, Math.PI * 2);
            ctx.lineTo(width / 2, 0);
          };
          ctx.lineCap = 'round';
          ctx.lineWidth = height;
          ctx.strokeStyle = piece.color;
          traceArc();
          ctx.stroke();
          ctx.strokeStyle = '#d6ad70';
          ctx.lineWidth = 1;
          traceArc();
          ctx.stroke();
          ctx.lineCap = 'butt';
        } else {
          ctx.beginPath();
          ctx.moveTo(-width / 2, 0);
          ctx.bezierCurveTo(-width * 0.25, -height / 2, width * 0.25, -height / 2, width / 2, 0);
          ctx.bezierCurveTo(width * 0.25, height / 2, -width * 0.25, height / 2, -width / 2, 0);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      });
      ctx.restore();

      const now = performance.now();
      currentPins.forEach((pin) => {
        if (pin.pieceIds.length > 0 && !pin.pieceIds.some((pieceId) => activeIds.has(pieceId))) return;
        const socket = currentPuzzle.sockets.find((candidate) => candidate.id === pin.socketId);
        if (!socket) return;
        const animation = pinAnimationsRef.current.get(pin.id);
        const progress = animation ? Math.min(1, (now - animation.startedAt) / 180) : 1;
        const x = animation ? animation.from.x + (animation.to.x - animation.from.x) * progress : socket.x;
        const y = animation ? animation.from.y + (animation.to.y - animation.from.y) * progress : socket.y;
        if (progress === 1) pinAnimationsRef.current.delete(pin.id);
        const selected = pin.id === selectedRef.current;
        const pulse = selected ? 2 + Math.sin(now / 110) * 1.4 : 0;
        if (selected) {
          ctx.beginPath();
          ctx.arc(x, y, 13 + pulse, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 227, 158, .92)';
          ctx.lineWidth = 2;
          ctx.shadowColor = '#f8d883';
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
        ctx.beginPath();
        ctx.arc(x, y, 5.2 + pulse, 0, Math.PI * 2);
        ctx.fillStyle = selected ? '#f4d58f' : '#d4a557';
        ctx.shadowColor = 'rgba(0,0,0,.7)';
        ctx.shadowBlur = 5;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#fff0c1';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x - 1.2, y - 1.4, 1.25, 0, Math.PI * 2);
        ctx.fillStyle = '#fff5d5';
        ctx.fill();
      });

      particlesRef.current = particlesRef.current.filter((particle) => particle.life > 0);
      particlesRef.current.forEach((particle) => {
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vy += 0.09;
        particle.life -= 1;
        ctx.globalAlpha = Math.max(0, particle.life / 42);
        ctx.fillStyle = '#dfb369';
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, 1.5 + particle.life / 18, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.restore();

      currentPuzzle.pieces.forEach((piece) => {
        const body = bodiesRef.current.get(piece.id);
        const constraints = anchorsRef.current.get(piece.id) ?? [];
        if (!body || cleared.has(piece.id) || constraints.length > 0 ||
          fallenRef.current.has(piece.id) || body.position.y <= FALL_THRESHOLD) return;
        fallenRef.current.add(piece.id);
        sound.play('clear');
        for (let index = 0; index < 22; index += 1) {
          particlesRef.current.push({
            x: body.position.x,
            y: LOGICAL_HEIGHT - 6,
            vx: (Math.random() - 0.5) * 4.2,
            vy: -Math.random() * 3.8,
            life: 24 + Math.random() * 18,
          });
        }
        Matter.Composite.remove(engine.world, body);
        bodiesRef.current.delete(piece.id);
        anchorsRef.current.delete(piece.id);
        onFallRef.current(piece.id);
      });
      frame = window.requestAnimationFrame(draw);
    };
    frame = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      Matter.Events.off(engine, 'collisionStart', onCollision);
      Matter.Engine.clear(engine);
      engineRef.current = null;
      bodiesRef.current.clear();
      anchorsRef.current.clear();
    };
  }, [puzzle, socketCovered]);

  useLayoutEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const previousAnchorCounts = new Map(
      [...bodiesRef.current].map(([pieceId, body]) => [
        pieceId,
        engine.world.constraints.filter((constraint) => constraint.bodyB === body).length,
      ])
    );
    for (const constraint of [...engine.world.constraints]) {
      Matter.Composite.remove(engine.world, constraint);
    }

    for (const hole of holesRef.current.values()) hole.hasScrew = false;
    for (const pin of pins) {
      if (pin.id === selectedPinId) continue;
      const hole = holesRef.current.get(pin.socketId);
      if (!hole) throw new Error(`Missing socket for pin ${pin.id}`);
      hole.hasScrew = true;
    }

    const nextAnchors = new Map<string, Matter.Constraint[]>();
    for (const [pieceId, body] of bodiesRef.current) {
      const piece = puzzle.pieces.find((candidate) => candidate.id === pieceId);
      if (!piece) throw new Error(`Missing plank definition for ${pieceId}`);
      const constraints: Matter.Constraint[] = [];
      for (const hole of holesRef.current.values()) {
        if (!hole.hasScrew) continue;
        for (const offset of piece.holeLocalOffsets) {
          const cos = Math.cos(body.angle);
          const sin = Math.sin(body.angle);
          const wx = body.position.x + offset.x * cos - offset.y * sin;
          const wy = body.position.y + offset.x * sin + offset.y * cos;
          if (Math.hypot(wx - hole.x, wy - hole.y) > 10) continue;
          // Matter.Constraint expects pointB in world-oriented offset from body.position at creation
          // (rotating it by body.angle - constraint.angleB on each step).
          const constraint = Matter.Constraint.create({
            label: hole.id,
            pointA: { x: hole.x, y: hole.y },
            bodyB: body,
            pointB: { x: hole.x - body.position.x, y: hole.y - body.position.y },
            stiffness: 1,
            damping: 0.05,
            length: 0,
          });
          Matter.Composite.add(engine.world, constraint);
          constraints.push(constraint);
        }
      }
      nextAnchors.set(pieceId, constraints);
      const constraintCount = constraints.length;
      const previousCount = previousAnchorCounts.get(pieceId) ?? 0;
      setBodyCollisionMask(body, constraintCount === 0 ? 0 : 1 << (piece.layer + 1));
      Matter.Sleeping.set(body, false);
      if (constraintCount === 0 && previousCount > 0) {
        Matter.Body.setVelocity(body, { x: 0, y: 2.5 });
      }
    }
    anchorsRef.current = nextAnchors;
  }, [pins, puzzle, selectedPinId]);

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
      (socket) => !occupied.has(socket.id) && !socketCovered(socket, activeIds)
    );
    onDeadlockChange(!hasMovablePin || !hasOpenDestination);
  }, [pins, puzzle, clearedPieceIds, socketCovered, onDeadlockChange]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = boardPoint(canvas, event.clientX, event.clientY);
    const active = new Set(puzzle.pieces.filter((piece) => !clearedPieceIds.includes(piece.id)).map((piece) => piece.id));
    const pin = pins
      .filter((candidate) => candidate.pieceIds.some((pieceId) => active.has(pieceId)))
      .map((candidate) => {
      const socket = puzzle.sockets.find((item) => item.id === candidate.socketId);
        return socket
          ? { candidate, distance: Math.hypot(socket.x - point.x, socket.y - point.y) }
          : null;
      })
      .filter((entry): entry is { candidate: PinState; distance: number } =>
        entry !== null && entry.distance <= HIT_RADIUS
      )
      .sort((first, second) => first.distance - second.distance)[0]?.candidate;
    if (pin) { onPinSelect(pin.id); sound.play('lift'); }
    else if (selectedPinId) {
      const occupied = new Set(pins.map((candidate) => candidate.socketId));
      const targetSocket = puzzle.sockets
        .map((socket) => ({ socket, distance: Math.hypot(socket.x - point.x, socket.y - point.y) }))
        .filter(({ socket, distance }) => !occupied.has(socket.id) && distance <= HIT_RADIUS)
        .sort((first, second) => first.distance - second.distance)[0]?.socket;
      if (!targetSocket) return;
      if (socketCovered(targetSocket, active)) sound.play('deadlock');
      else { onSocketDrop(targetSocket.id); sound.play('lock'); }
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
