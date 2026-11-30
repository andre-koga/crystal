import { describe, expect, it } from "vitest";
import { buildGraph, orientGraphEdges } from "./layout";
import type { GraphRelation, GraphTopic } from "./types";

const rootTopicId = "aaaaaaaa-0000-0000-0000-000000000001";
const childTopicId = "bbbbbbbb-0000-0000-0000-000000000002";

function topic(overrides: Partial<GraphTopic> & { id: string }): GraphTopic {
  const { id, ...other } = overrides;
  return {
    id,
    user_id: "user-1",
    parent_id: null,
    title: "Topic",
    summary: "",
    pos_x: null,
    pos_y: null,
    created_by: "user",
    created_at: "2026-11-30T12:00:00.000Z",
    updated_at: "2026-11-30T12:00:00.000Z",
    ...other,
  };
}

describe("knowledge graph layout", () => {
  it("renders only real topics and connects actual parent-child relationships", () => {
    const topics = [
      topic({ id: rootTopicId, title: "Physics" }),
      topic({ id: childTopicId, title: "Optics", parent_id: rootTopicId }),
    ];
    const graph = buildGraph(topics, []);

    expect(graph.nodes.map((node) => node.id)).toEqual([
      rootTopicId,
      childTopicId,
    ]);
    expect(graph.edges).toMatchObject([
      {
        id: `tree:${childTopicId}`,
        source: rootTopicId,
        target: childTopicId,
        sourceHandle: expect.stringMatching(/^source-(top|right|bottom|left)$/),
        targetHandle: expect.stringMatching(/^target-(top|right|bottom|left)$/),
      },
    ]);
    expect(graph.edges).toHaveLength(1);
    expect(
      graph.nodes.every(
        (node) =>
          Number.isFinite(node.position.x) && Number.isFinite(node.position.y),
      ),
    ).toBe(true);
    expect(graph.edges.every((edge) => edge.type === "default")).toBe(true);
    const firstTopic = graph.nodes.find((node) => node.type === "topic");
    expect(firstTopic?.data.showLabel).toBe(true);
    expect(firstTopic?.data.nodeSize).toBeGreaterThan(0);
    expect(
      Math.abs(graph.nodes[0].position.x - graph.nodes[1].position.x),
    ).toBeGreaterThan(1);
    expect(
      Math.abs(graph.nodes[0].position.y - graph.nodes[1].position.y),
    ).toBeGreaterThan(1);
  });

  it("leaves unlinked top-level topics as independent graph nodes", () => {
    const graph = buildGraph(
      [topic({ id: rootTopicId }), topic({ id: childTopicId })],
      [],
    );

    expect(graph.nodes.map((node) => node.id)).toEqual([
      rootTopicId,
      childTopicId,
    ]);
    expect(graph.edges).toEqual([]);
  });

  it("uses saved positions as deterministic starting points for the physics layout", () => {
    const savedTopic = topic({ id: rootTopicId, pos_x: 512.5, pos_y: -128 });
    const graph = buildGraph([savedTopic], []);
    const repeatedGraph = buildGraph([savedTopic], []);
    const unplacedGraph = buildGraph([topic({ id: rootTopicId })], []);

    expect(graph.nodes[0].position).toEqual(repeatedGraph.nodes[0].position);
    expect(graph.nodes[0].position).toEqual({ x: 512.5, y: -128 });
    expect(graph.nodes[0].position).not.toEqual(
      unplacedGraph.nodes[0].position,
    );
  });

  it("exposes physics frames from the seeded layout through its settled positions", () => {
    const graph = buildGraph(
      [
        topic({ id: rootTopicId }),
        topic({ id: childTopicId, parent_id: rootTopicId }),
      ],
      [],
    );

    expect(graph.frames.length).toBeGreaterThan(1);
    expect(graph.frames[0].get(rootTopicId)).toEqual(
      graph.seedNodes[0].position,
    );
    expect(graph.frames.at(-1)?.get(rootTopicId)).toEqual(
      graph.nodes[0].position,
    );
    expect(graph.frames[0].get(rootTopicId)).not.toEqual(
      graph.nodes[0].position,
    );
  });

  it("renders related-topic links as dashed edges", () => {
    const relation: GraphRelation = {
      id: "cccccccc-0000-0000-0000-000000000003",
      user_id: "user-1",
      source_topic_id: rootTopicId,
      target_topic_id: childTopicId,
      label: "related to",
      created_at: "2026-11-30T12:00:00.000Z",
    };
    const graph = buildGraph(
      [topic({ id: rootTopicId }), topic({ id: childTopicId })],
      [relation],
    );
    const edge = graph.edges.find(
      (item) => item.id === `related:${relation.id}`,
    );

    expect(edge?.source).toBe(rootTopicId);
    expect(edge?.target).toBe(childTopicId);
    expect(edge?.type).toBe("default");
    expect(edge?.sourceHandle).toMatch(/^source-(top|right|bottom|left)$/);
    expect(edge?.targetHandle).toMatch(/^target-(top|right|bottom|left)$/);
    expect(edge?.style?.strokeDasharray).toBe("3 5");
    expect(edge?.selectable).toBe(true);
  });

  it("updates edge handles when nodes move across one another", () => {
    const graph = buildGraph(
      [
        topic({ id: rootTopicId }),
        topic({ id: childTopicId, parent_id: rootTopicId }),
      ],
      [],
    );
    const positions = new Map([
      [rootTopicId, { x: 0, y: 0 }],
      [childTopicId, { x: 200, y: 0 }],
    ]);
    const right = orientGraphEdges(graph.edges, positions);
    expect(right[0]).toMatchObject({
      sourceHandle: "source-right",
      targetHandle: "target-left",
    });
    positions.set(childTopicId, { x: 0, y: -200 });
    const above = orientGraphEdges(right, positions);
    expect(above[0]).toMatchObject({
      sourceHandle: "source-top",
      targetHandle: "target-bottom",
    });
    expect(orientGraphEdges(above, positions)).toBe(above);
  });
});
