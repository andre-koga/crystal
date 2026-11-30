import type {
  GraphEdge,
  GraphNode,
  GraphRelation,
  GraphTopic,
  TopicGraphNode,
} from "./types";

export const ROOT_ID = "you";
export const ROOT_WIDTH = 126;
export const ROOT_HEIGHT = 72;
export const TOPIC_WIDTH = 228;
export const TOPIC_HEIGHT = 88;

const ROOT_LINK_DISTANCE = 330;
const TREE_LINK_DISTANCE = 280;
const RELATED_LINK_DISTANCE = 250;
const CHARGE_STRENGTH = 26_000;
const COLLISION_GAP = 34;
const DAMPING = 0.76;

type Point = { x: number; y: number };

type SimNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mobility: number;
  anchor: Point | null;
};

type SimLink = {
  source: SimNode;
  target: SimNode;
  distance: number;
  strength: number;
};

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

function seedTopicPositions(topics: GraphTopic[]) {
  const topicsById = new Map(topics.map((topic) => [topic.id, topic]));
  const topLevelTopics = topics
    .filter((topic) => topic.parent_id === null)
    .sort((a, b) => a.id.localeCompare(b.id));
  const rootIndex = new Map(
    topLevelTopics.map((topic, index) => [topic.id, index]),
  );
  const positionById = new Map<string, Point>([[ROOT_ID, { x: 0, y: 0 }]]);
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
        x: Math.cos(angle) * ROOT_LINK_DISTANCE,
        y: Math.sin(angle) * ROOT_LINK_DISTANCE,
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
      const radius = ROOT_LINK_DISTANCE + stableUnit(`${topic.id}:r`) * 42;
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

function settlePositions(
  nodes: GraphNode[],
  edges: GraphEdge[],
  savedPositions: Map<string, Point>,
) {
  const simNodes: SimNode[] = nodes.map((node) => {
    const isRoot = node.id === ROOT_ID;
    const width = isRoot ? ROOT_WIDTH : TOPIC_WIDTH;
    const height = isRoot ? ROOT_HEIGHT : TOPIC_HEIGHT;
    const saved = savedPositions.get(node.id) ?? null;
    return {
      id: node.id,
      x: node.position.x + width / 2,
      y: node.position.y + height / 2,
      vx: 0,
      vy: 0,
      radius: Math.hypot(width / 2, height / 2),
      mobility: isRoot ? 0 : saved ? 0.48 : 1,
      anchor: saved,
    };
  });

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
        distance:
          source.id === ROOT_ID
            ? ROOT_LINK_DISTANCE
            : isRelated
              ? RELATED_LINK_DISTANCE
              : TREE_LINK_DISTANCE,
        strength: isRelated ? 0.022 : 0.03,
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
      simNodes.map((node) => {
        const width = node.id === ROOT_ID ? ROOT_WIDTH : TOPIC_WIDTH;
        const height = node.id === ROOT_ID ? ROOT_HEIGHT : TOPIC_HEIGHT;
        return [node.id, { x: node.x - width / 2, y: node.y - height / 2 }];
      }),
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
        a.vx -= unitX * charge * a.mobility;
        a.vy -= unitY * charge * a.mobility;
        b.vx += unitX * charge * b.mobility;
        b.vy += unitY * charge * b.mobility;

        const minimumDistance = a.radius + b.radius + COLLISION_GAP;
        if (distance < minimumDistance) {
          const collision =
            Math.min(8, (minimumDistance - distance) * 0.085) * alpha;
          a.vx -= unitX * collision * a.mobility;
          a.vy -= unitY * collision * a.mobility;
          b.vx += unitX * collision * b.mobility;
          b.vy += unitY * collision * b.mobility;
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

      link.source.vx += forceX * link.source.mobility;
      link.source.vy += forceY * link.source.mobility;
      link.target.vx -= forceX * link.target.mobility;
      link.target.vy -= forceY * link.target.mobility;
    }

    for (const node of simNodes) {
      if (node.mobility === 0) continue;

      node.vx -= node.x * 0.0011 * alpha;
      node.vy -= node.y * 0.0011 * alpha;

      if (node.anchor) {
        node.vx += (node.anchor.x - node.x) * 0.035 * alpha;
        node.vy += (node.anchor.y - node.y) * 0.035 * alpha;
      }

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
  const savedPositions = new Map(
    topics.filter(hasSavedPosition).map((topic) => [
      topic.id,
      {
        x: topic.pos_x! + TOPIC_WIDTH / 2,
        y: topic.pos_y! + TOPIC_HEIGHT / 2,
      },
    ]),
  );

  const initialNodes: GraphNode[] = [
    {
      id: ROOT_ID,
      type: "root",
      position: {
        x: -ROOT_WIDTH / 2,
        y: -ROOT_HEIGHT / 2,
      },
      data: { label: "YOU" },
      draggable: false,
      selectable: true,
    },
    ...topics.map((topic): TopicGraphNode => {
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
        },
      };
    }),
  ];

  const treeEdges: GraphEdge[] = topics.map((topic) => ({
    id: `tree:${topic.id}`,
    source: topic.parent_id ?? ROOT_ID,
    target: topic.id,
    type: "default",
    style: { stroke: "#9299a6", strokeWidth: 1.5 },
    selectable: false,
    deletable: false,
  }));
  const relationEdges: GraphEdge[] = relations.map((relation) => ({
    id: `related:${relation.id}`,
    source: relation.source_topic_id,
    target: relation.target_topic_id,
    type: "default",
    data: { relationId: relation.id },
    label: relation.label ?? undefined,
    style: { stroke: "#7666d8", strokeWidth: 1.75, strokeDasharray: "7 5" },
    selectable: true,
    deletable: false,
  }));
  const edges = [...treeEdges, ...relationEdges];
  const { positions: settledPositions, frames } = settlePositions(
    initialNodes,
    edges,
    savedPositions,
  );
  const nodes = initialNodes.map((node) => ({
    ...node,
    position: settledPositions.get(node.id) ?? node.position,
  }));

  return { nodes, seedNodes: initialNodes, edges, frames };
}
