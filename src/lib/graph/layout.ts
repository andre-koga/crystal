import type { GraphEdge, GraphNode, GraphRelation, GraphTopic } from "./types";

export const TOPIC_WIDTH = 18;
export const TOPIC_HEIGHT = 18;

type Point = { x: number; y: number };

export function orientGraphEdges(
  edges: GraphEdge[],
  positions: Map<string, Point>,
) {
  let changed = false;
  const oriented = edges.map((edge) => {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) return edge;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const sides =
      Math.abs(dx) >= Math.abs(dy)
        ? dx >= 0
          ? ["right", "left"]
          : ["left", "right"]
        : dy >= 0
          ? ["bottom", "top"]
          : ["top", "bottom"];
    const sourceHandle = `source-${sides[0]}`;
    const targetHandle = `target-${sides[1]}`;
    if (
      edge.sourceHandle === sourceHandle &&
      edge.targetHandle === targetHandle
    )
      return edge;
    changed = true;
    return { ...edge, sourceHandle, targetHandle };
  });
  return changed ? oriented : edges;
}

/** Seed an even distribution; subsequent positions are owned by the live simulation. */
export function buildGraph(topics: GraphTopic[], relations: GraphRelation[]) {
  const topicIds = new Set(topics.map((topic) => topic.id));
  const degreeById = new Map(topics.map((topic) => [topic.id, 0]));
  const sortedIds = [...topicIds].sort();
  const indexById = new Map(sortedIds.map((id, index) => [id, index]));
  const treeEdges: GraphEdge[] = topics
    .filter(
      (topic) => topic.parent_id !== null && topicIds.has(topic.parent_id),
    )
    .map((topic) => ({
      id: `tree:${topic.id}`,
      source: topic.parent_id!,
      target: topic.id,
      type: "default",
      style: { stroke: "#94a3b8", strokeWidth: 1, opacity: 0.45 },
      selectable: false,
      deletable: false,
    }));
  const relationEdges: GraphEdge[] = relations
    .filter(
      (relation) =>
        topicIds.has(relation.source_topic_id) &&
        topicIds.has(relation.target_topic_id),
    )
    .map((relation) => ({
      id: `related:${relation.id}`,
      source: relation.source_topic_id,
      target: relation.target_topic_id,
      type: "default",
      data: { relationId: relation.id },
      label: relation.label ?? undefined,
      style: {
        stroke: "#a78bfa",
        strokeWidth: 1.25,
        strokeDasharray: "3 5",
        opacity: 0.7,
      },
      selectable: true,
      deletable: false,
    }));
  const edges = [...treeEdges, ...relationEdges];
  for (const edge of edges) {
    degreeById.set(edge.source, (degreeById.get(edge.source) ?? 0) + 1);
    degreeById.set(edge.target, (degreeById.get(edge.target) ?? 0) + 1);
  }

  const nodes: GraphNode[] = topics.map((topic) => {
    const index = indexById.get(topic.id) ?? 0;
    // A golden-angle spiral avoids a rigid radial hierarchy while staying deterministic.
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const radius = topics.length === 1 ? 0 : 80 * Math.sqrt(index + 1);
    return {
      id: topic.id,
      type: "topic",
      position: {
        x: Math.cos(angle) * radius - TOPIC_WIDTH / 2,
        y: Math.sin(angle) * radius - TOPIC_HEIGHT / 2,
      },
      data: {
        title: topic.title,
        summary: topic.summary,
        createdBy: topic.created_by,
        nodeSize: Math.min(
          18,
          9 + Math.sqrt(degreeById.get(topic.id) ?? 0) * 2,
        ),
        showLabel: topics.length <= 18,
      },
    };
  });
  const positions = new Map(nodes.map((node) => [node.id, node.position]));
  return { nodes, edges: orientGraphEdges(edges, positions) };
}
