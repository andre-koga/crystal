import type { GraphEdge, GraphNode } from "./types";

type Point = { x: number; y: number };
type Body = Point & { vx: number; vy: number; fixed: boolean };

/** A live simulation. Coordinates are React Flow's node positions. */
export function createGraphSimulation(nodes: GraphNode[], edges: GraphEdge[]) {
  const bodies = new Map<string, Body>(
    nodes.map((node) => [
      node.id,
      { ...node.position, vx: 0, vy: 0, fixed: false },
    ]),
  );
  const links = edges.flatMap((edge) => {
    const source = bodies.get(edge.source);
    const target = bodies.get(edge.target);
    return source && target
      ? [{ source, target, length: edge.id.startsWith("related:") ? 125 : 145 }]
      : [];
  });
  const all = [...bodies.values()];
  let alpha = 1;
  let frames = 0;

  function reheat() {
    alpha = 1;
    frames = 0;
  }

  return {
    pin(id: string, position: Point) {
      const body = bodies.get(id);
      if (!body) return;
      Object.assign(body, position, { vx: 0, vy: 0, fixed: true });
      reheat();
    },
    move(id: string, position: Point) {
      const body = bodies.get(id);
      if (!body) return;
      Object.assign(body, position, { vx: 0, vy: 0 });
      reheat();
    },
    release(id: string, position: Point) {
      const body = bodies.get(id);
      if (!body) return;
      Object.assign(body, position, { fixed: false });
      reheat();
    },
    tick() {
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i];
          const b = all[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let distance = Math.hypot(dx, dy);
          if (distance < 0.01) {
            dx = 1;
            dy = 0;
            distance = 1;
          }
          const force = Math.min(6, 11000 / (distance * distance)) * alpha;
          const fx = (dx / distance) * force;
          const fy = (dy / distance) * force;
          if (!a.fixed) {
            a.vx -= fx;
            a.vy -= fy;
          }
          if (!b.fixed) {
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      for (const { source, target, length } of links) {
        const dx = target.x - source.x;
        const dy = target.y - source.y;
        const distance = Math.max(Math.hypot(dx, dy), 0.01);
        const force = (distance - length) * 0.025 * alpha;
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        if (!source.fixed) {
          source.vx += fx;
          source.vy += fy;
        }
        if (!target.fixed) {
          target.vx -= fx;
          target.vy -= fy;
        }
      }

      let maxSpeed = 0;
      for (const body of all) {
        if (body.fixed) continue;
        body.vx = Math.max(
          -15,
          Math.min(15, (body.vx - body.x * 0.002 * alpha) * 0.84),
        );
        body.vy = Math.max(
          -15,
          Math.min(15, (body.vy - body.y * 0.002 * alpha) * 0.84),
        );
        body.x = Math.max(-12000, Math.min(12000, body.x + body.vx));
        body.y = Math.max(-12000, Math.min(12000, body.y + body.vy));
        maxSpeed = Math.max(maxSpeed, Math.hypot(body.vx, body.vy));
      }
      alpha = Math.max(0.02, alpha * 0.99);
      frames++;
      return {
        positions: new Map(
          [...bodies].map(([id, body]) => [id, { x: body.x, y: body.y }]),
        ),
        active: frames < 600 && (alpha > 0.03 || maxSpeed > 0.015),
      };
    },
  };
}
