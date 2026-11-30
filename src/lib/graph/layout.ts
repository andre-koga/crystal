import type {
  GraphEdge,
  GraphNode,
  GraphRelation,
  GraphTopic,
  TopicGraphNode,
} from "./types";

export const TOPIC_WIDTH = 18;
export const TOPIC_HEIGHT = 18;

const CENTER_SEED_RADIUS = 170;
const TREE_LINK_DISTANCE = 140;
const RELATED_LINK_DISTANCE = 125;
const CHARGE_STRENGTH = 8_500;
const COLLISION_GAP = 18;
const DAMPING = 0.82;

type Point = { x: number; y: number };

type SimNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
};

type SimLink = {
  source: SimNode;
  target: SimNode;
  distance: number;
  strength: number;
};

type HandleSide = "top" | "right" | "bottom" | "left";

function stableUnit(seed: string) {
  let hash = 2166136261;
  for (const character of seed) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}

function stableAngle(seed: string) {
  return stableUnit(seed) * Math.PI * 2;
}

function hasSavedPosition(topic: GraphTopic) {
  return Number.isFinite(topic.pos_x) && Number.isFinite(topic.pos_y);
}

function edgeHandleSides(source: Point, target: Point) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { source: "right" as HandleSide, target: "left" as HandleSide }
      : { source: "left" as HandleSide, target: "right" as HandleSide };
  }

  return dy >= 0
    ? { source: "bottom" as HandleSide, target: "top" as HandleSide }
    : { source: "top" as HandleSide, target: "bottom" as HandleSide };
}

export function orientGraphEdges(
  edges: GraphEdge[],
  positions: Map<string, Point>,
) {
  let changed = false;
  const oriented = edges.map((edge) => {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) return edge;
    const sides = edgeHandleSides(source, target);
    const sourceHandle = `source-${sides.source}`;
    const targetHandle = `target-${sides.target}`;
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

function seedTopicPositions(topics: GraphTopic[]) {
  const topicsById = new Map(topics.map((topic) => [topic.id, topic]));
  const topLevelTopics = topics
    .filter((topic) => topic.parent_id === null)
    .sort((a, b) => a.id.localeCompare(b.id));
  const rootIndex = new Map(
    topLevelTopics.map((topic, index) => [topic.id, index]),
  );
  const positionById = new Map<string, Point>();
  const resolving = new Set<string>();

  const seed = (topic: GraphTopic): Point => {
    const existing = positionById.get(topic.id);
    if (existing) return existing;

    if (hasSavedPosition(topic)) {
      const saved = {
        x: topic.pos_x! + TOPIC_WIDTH / 2,
        y: topic.pos_y! + TOPIC_HEIGHT / 2,
      };
      positionById.set(topic.id, saved);
      return saved;
    }

    if (resolving.has(topic.id)) {
      const angle = stableAngle(topic.id);
      return {
        x: Math.cos(angle) * CENTER_SEED_RADIUS,
        y: Math.sin(angle) * CENTER_SEED_RADIUS,
      };
    }

    resolving.add(topic.id);
    const parent = topic.parent_id ? topicsById.get(topic.parent_id) : null;

    let point: Point;
    if (parent) {
      const parentPoint = seed(parent);
      const angle = stableAngle(topic.id);
      const radius = TREE_LINK_DISTANCE + stableUnit(`${topic.id}:r`) * 52;
      point = {
        x: parentPoint.x + Math.cos(angle) * radius,
        y: parentPoint.y + Math.sin(angle) * radius,
      };
    } else {
      const index = rootIndex.get(topic.id) ?? 0;
      const count = Math.max(topLevelTopics.length, 1);
      const angle = -Math.PI / 2 + (Math.PI * 2 * (index + 0.5)) / count;
      const radius = CENTER_SEED_RADIUS + stableUnit(`${topic.id}:r`) * 42;
      point = {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
      };
    }

    resolving.delete(topic.id);
    positionById.set(topic.id, point);
    return point;
  };

  for (const topic of topics) seed(topic);
  return positionById;
}

function settlePositions(nodes: GraphNode[], edges: GraphEdge[]) {
  const simNodes: SimNode[] = nodes.map((node) => ({
    id: node.id,
    x: node.position.x + TOPIC_WIDTH / 2,
    y: node.position.y + TOPIC_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: Math.hypot(TOPIC_WIDTH / 2, TOPIC_HEIGHT / 2),
  }));

  const nodeById = new Map(simNodes.map((node) => [node.id, node]));
  const links: SimLink[] = edges.flatMap((edge) => {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) return [];

    const isRelated = edge.id.startsWith("related:");
    return [
      {
        source,
        target,
        distance: isRelated ? RELATED_LINK_DISTANCE : TREE_LINK_DISTANCE,
        strength: isRelated ? 0.025 : 0.035,
      },
    ];
  });

  const iterations = Math.max(
    32,
    Math.min(220, Math.floor(24_000 / Math.max(simNodes.length, 1))),
  );
  const frameInterval = Math.max(1, Math.ceil(iterations / 24));
  const snapshot = () =>
    new Map(
      simNodes.map((node) => [
        node.id,
        { x: node.x - TOPIC_WIDTH / 2, y: node.y - TOPIC_HEIGHT / 2 },
      ]),
    );
  const frames = [snapshot()];
  if (simNodes.length < 2) {
    return { positions: frames[0], frames };
  }

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const alpha = 1 - (iteration / iterations) * 0.82;

    for (let left = 0; left < simNodes.length; left += 1) {
      const a = simNodes[left];

      for (let right = left + 1; right < simNodes.length; right += 1) {
        const b = simNodes[right];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance = Math.hypot(dx, dy);

        if (distance < 0.01) {
          const angle = stableAngle(`${a.id}:${b.id}`);
          dx = Math.cos(angle) * 0.01;
          dy = Math.sin(angle) * 0.01;
          distance = 0.01;
        }

        const unitX = dx / distance;
        const unitY = dy / distance;
        const charge =
          Math.min(3.2, CHARGE_STRENGTH / (distance * distance)) * alpha;
        a.vx -= unitX * charge;
        a.vy -= unitY * charge;
        b.vx += unitX * charge;
        b.vy += unitY * charge;

        const minimumDistance = a.radius + b.radius + COLLISION_GAP;
        if (distance < minimumDistance) {
          const collision =
            Math.min(8, (minimumDistance - distance) * 0.085) * alpha;
          a.vx -= unitX * collision;
          a.vy -= unitY * collision;
          b.vx += unitX * collision;
          b.vy += unitY * collision;
        }
      }
    }

    for (const link of links) {
      const dx = link.target.x - link.source.x;
      const dy = link.target.y - link.source.y;
      const distance = Math.max(Math.hypot(dx, dy), 0.01);
      const force = (distance - link.distance) * link.strength * alpha;
      const forceX = (dx / distance) * force;
      const forceY = (dy / distance) * force;

      link.source.vx += forceX;
      link.source.vy += forceY;
      link.target.vx -= forceX;
      link.target.vy -= forceY;
    }

    for (const node of simNodes) {
      node.vx -= node.x * 0.0011 * alpha;
      node.vy -= node.y * 0.0011 * alpha;

      node.vx = Math.max(-18, Math.min(18, node.vx * DAMPING));
      node.vy = Math.max(-18, Math.min(18, node.vy * DAMPING));
      node.x = Math.max(-12_000, Math.min(12_000, node.x + node.vx));
      node.y = Math.max(-12_000, Math.min(12_000, node.y + node.vy));
    }

    if ((iteration + 1) % frameInterval === 0 || iteration === iterations - 1) {
      frames.push(snapshot());
    }
  }

  return { positions: snapshot(), frames };
}

export function buildGraph(topics: GraphTopic[], relations: GraphRelation[]) {
  const seededPositions = seedTopicPositions(topics);
  const degreeById = new Map(topics.map((topic) => [topic.id, 0]));
  const topicIds = new Set(topics.map((topic) => topic.id));
  for (const topic of topics) {
    if (topic.parent_id && topicIds.has(topic.parent_id)) {
      degreeById.set(topic.id, (degreeById.get(topic.id) ?? 0) + 1);
      degreeById.set(
        topic.parent_id,
        (degreeById.get(topic.parent_id) ?? 0) + 1,
      );
    }
  }
  for (const relation of relations) {
    degreeById.set(
      relation.source_topic_id,
      (degreeById.get(relation.source_topic_id) ?? 0) + 1,
    );
    degreeById.set(
      relation.target_topic_id,
      (degreeById.get(relation.target_topic_id) ?? 0) + 1,
    );
  }

  const initialNodes: GraphNode[] = topics.map((topic): TopicGraphNode => {
    const center = seededPositions.get(topic.id) ?? { x: 0, y: 0 };
    return {
      id: topic.id,
      type: "topic",
      position: {
        x: center.x - TOPIC_WIDTH / 2,
        y: center.y - TOPIC_HEIGHT / 2,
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
  const { positions: settledPositions, frames } = settlePositions(
    initialNodes,
    edges,
  );
  const nodes = initialNodes.map((node) => ({
    ...node,
    position: settledPositions.get(node.id) ?? node.position,
  }));
  const edgesWithDirectionalHandles = orientGraphEdges(edges, settledPositions);

  return {
    nodes,
    seedNodes: initialNodes,
    edges: edgesWithDirectionalHandles,
    frames,
  };
}
