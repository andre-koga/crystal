import { describe, expect, it } from "vitest";
import { createGraphSimulation } from "./physics";
import type { GraphEdge, GraphNode } from "./types";

function node(id: string, x: number, y: number): GraphNode {
  return {
    id,
    type: "topic",
    position: { x, y },
    data: {
      title: id,
      summary: "",
      createdBy: "user",
      nodeSize: 10,
      showLabel: true,
    },
  };
}

describe("live graph physics", () => {
  it("keeps dragged nodes under the pointer while other nodes react", () => {
    const simulation = createGraphSimulation(
      [node("a", 0, 0), node("b", 120, 0)],
      [],
    );
    simulation.pin("a", { x: 115, y: 0 });
    const first = simulation.tick();
    expect(first.positions.get("a")).toEqual({ x: 115, y: 0 });
    expect(first.positions.get("b")!.x).toBeGreaterThan(120);
    simulation.move("a", { x: 140, y: 20 });
    expect(simulation.tick().positions.get("a")).toEqual({ x: 140, y: 20 });
    simulation.release("a", { x: 140, y: 20 });
    expect(simulation.tick().positions.get("a")).not.toEqual({ x: 140, y: 20 });
  });

  it("applies attraction along real links and restarts after cooling", () => {
    const edge: GraphEdge = {
      id: "tree:b",
      source: "a",
      target: "b",
      type: "default",
    };
    const simulation = createGraphSimulation(
      [node("a", -300, 0), node("b", 300, 0)],
      [edge],
    );
    const first = simulation.tick();
    expect(first.positions.get("a")!.x).toBeGreaterThan(-300);
    expect(first.positions.get("b")!.x).toBeLessThan(300);
    let result = first;
    for (let i = 0; i < 650 && result.active; i++) result = simulation.tick();
    expect(result.active).toBe(false);
    simulation.pin("a", { x: -500, y: 0 });
    expect(simulation.tick().active).toBe(true);
  });

  it("keeps overlapping nodes finite and separates them", () => {
    const simulation = createGraphSimulation(
      [node("a", 0, 0), node("b", 0, 0)],
      [],
    );
    const result = simulation.tick();
    expect(result.positions.get("a")!.x).toBeLessThan(
      result.positions.get("b")!.x,
    );
    for (const position of result.positions.values()) {
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(
        true,
      );
    }
  });
});
