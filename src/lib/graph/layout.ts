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
const LAYER_GAP = 340;
const START_ANGLE = -Math.PI / 2;
const FULL_CIRCLE = Math.PI * 2;

export function buildGraph(topics: GraphTopic[], relations: GraphRelation[]) {
  const childrenByParent = new Map<string | null, GraphTopic[]>();
  for (const topic of topics) {
    const children = childrenByParent.get(topic.parent_id) ?? [];
    children.push(topic);
    childrenByParent.set(topic.parent_id, children);
  }

  const leafCount = (topic: GraphTopic): number => {
    const children = childrenByParent.get(topic.id) ?? [];
    return children.length === 0
      ? 1
      : children.reduce((total, child) => total + leafCount(child), 0);
  };

  const positionById = new Map<string, { x: number; y: number }>();
  const rootChildren = childrenByParent.get(null) ?? [];
  const placeBranch = (
    topic: GraphTopic,
    start: number,
    end: number,
    depth: number,
  ) => {
    const angle = (start + end) / 2;
    const radius = depth * LAYER_GAP;
    positionById.set(topic.id, {
      x: Math.cos(angle) * radius - TOPIC_WIDTH / 2,
      y: Math.sin(angle) * radius - TOPIC_HEIGHT / 2,
    });

    const children = childrenByParent.get(topic.id) ?? [];
    const totalLeaves = children.reduce(
      (total, child) => total + leafCount(child),
      0,
    );
    let cursor = start;
    for (const child of children) {
      const childSpan = ((end - start) * leafCount(child)) / totalLeaves;
      placeBranch(child, cursor, cursor + childSpan, depth + 1);
      cursor += childSpan;
    }
  };

  const totalRootLeaves = rootChildren.reduce(
    (total, child) => total + leafCount(child),
    0,
  );
  let cursor = START_ANGLE;
  for (const rootChild of rootChildren) {
    const childSpan = (FULL_CIRCLE * leafCount(rootChild)) / totalRootLeaves;
    placeBranch(rootChild, cursor, cursor + childSpan, 1);
    cursor += childSpan;
  }

  const nodes: GraphNode[] = [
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
      const laidOut = positionById.get(topic.id);
      const hasSavedPosition =
        typeof topic.pos_x === "number" && typeof topic.pos_y === "number";
      return {
        id: topic.id,
        type: "topic",
        position: hasSavedPosition
          ? { x: topic.pos_x!, y: topic.pos_y! }
          : (laidOut ?? { x: ROOT_WIDTH + 180, y: -TOPIC_HEIGHT / 2 }),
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
    type: "smoothstep",
    style: { stroke: "#9299a6", strokeWidth: 1.5 },
    selectable: false,
    deletable: false,
  }));
  const relationEdges: GraphEdge[] = relations.map((relation) => ({
    id: `related:${relation.id}`,
    source: relation.source_topic_id,
    target: relation.target_topic_id,
    type: "smoothstep",
    data: { relationId: relation.id },
    label: relation.label ?? undefined,
    style: { stroke: "#7666d8", strokeWidth: 1.75, strokeDasharray: "7 5" },
    selectable: true,
    deletable: false,
  }));

  return { nodes, edges: [...treeEdges, ...relationEdges] };
}
