import type { Edge, Node } from "@xyflow/react";

export type GraphTopic = {
  id: string;
  user_id: string;
  parent_id: string | null;
  title: string;
  summary: string;
  pos_x: number | null;
  pos_y: number | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type GraphRelation = {
  id: string;
  user_id: string;
  source_topic_id: string;
  target_topic_id: string;
  label: string | null;
  created_at: string;
};

export type GraphThread = {
  id: string;
  topic_id: string | null;
  title: string;
  phase: "awaiting_explanation" | "tutoring";
  updated_at: string;
};

export type TopicNodeData = {
  title: string;
  summary: string;
  createdBy: string;
};
export type RootNodeData = { label: string };
export type TopicGraphNode = Node<TopicNodeData, "topic">;
export type RootGraphNode = Node<RootNodeData, "root">;
export type GraphNode = TopicGraphNode | RootGraphNode;
export type GraphEdge = Edge<{ relationId?: string }, "smoothstep">;
