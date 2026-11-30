import { describe, expect, it } from "vitest";
import { buildGraph, ROOT_ID } from "./layout";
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
  it("adds the virtual YOU root and maps the topic hierarchy to edges", () => {
    const topics = [
      topic({ id: rootTopicId, title: "Physics" }),
      topic({ id: childTopicId, title: "Optics", parent_id: rootTopicId }),
    ];
    const graph = buildGraph(topics, []);

    expect(graph.nodes.map((node) => node.id)).toEqual([
      ROOT_ID,
      rootTopicId,
      childTopicId,
    ]);
    expect(graph.nodes[0]).toMatchObject({
      type: "root",
      data: { label: "YOU" },
      draggable: false,
    });
    expect(graph.nodes[0].position).toEqual({ x: -63, y: -36 });
    expect(graph.edges).toMatchObject([
      { id: `tree:${rootTopicId}`, source: ROOT_ID, target: rootTopicId },
      {
        id: `tree:${childTopicId}`,
        source: rootTopicId,
        target: childTopicId,
      },
    ]);
    expect(
      graph.nodes.slice(1).every((node) => Number.isFinite(node.position.x)),
    ).toBe(true);
    expect(graph.edges.every((edge) => edge.type === "default")).toBe(true);
    expect(
      Math.abs(graph.nodes[1].position.x - graph.nodes[2].position.x),
    ).toBeGreaterThan(1);
    expect(
      Math.abs(graph.nodes[1].position.y - graph.nodes[2].position.y),
    ).toBeGreaterThan(1);
  });

  it("uses saved positions as deterministic starting points for the physics layout", () => {
    const savedTopic = topic({ id: rootTopicId, pos_x: 512.5, pos_y: -128 });
    const graph = buildGraph([savedTopic], []);
    const repeatedGraph = buildGraph([savedTopic], []);
    const unplacedGraph = buildGraph([topic({ id: rootTopicId })], []);

    expect(graph.nodes[1].position).toEqual(repeatedGraph.nodes[1].position);
    expect(graph.nodes[1].position).not.toEqual({ x: 512.5, y: -128 });
    expect(graph.nodes[1].position).not.toEqual(
      unplacedGraph.nodes[1].position,
    );
  });

  it("exposes physics frames from the seeded layout through its settled positions", () => {
    const graph = buildGraph([topic({ id: rootTopicId })], []);

    expect(graph.frames.length).toBeGreaterThan(1);
    expect(graph.frames[0].get(rootTopicId)).toEqual(
      graph.seedNodes[1].position,
    );
    expect(graph.frames.at(-1)?.get(rootTopicId)).toEqual(
      graph.nodes[1].position,
    );
    expect(graph.frames[0].get(rootTopicId)).not.toEqual(
      graph.nodes[1].position,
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
    expect(edge?.style?.strokeDasharray).toBe("7 5");
    expect(edge?.selectable).toBe(true);
  });
});
