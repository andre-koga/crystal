"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type NodeProps,
  type NodeTypes,
  type OnNodeDrag,
  type OnConnect,
} from "@xyflow/react";
import { buildGraph, orientGraphEdges } from "@/lib/graph/layout";
import { createGraphSimulation } from "@/lib/graph/physics";
import { threadsForTopic } from "@/lib/graph/threads";
import type {
  GraphEdge,
  GraphNode,
  GraphRelation,
  GraphThread,
  GraphTopic,
  TopicGraphNode,
} from "@/lib/graph/types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signOut } from "@/app/auth/actions";
import { createThreadInTopic, createUnplacedThread } from "./actions";
import {
  createTopic,
  deleteTopic,
  linkTopics,
  renameTopic,
  saveTopicPosition,
  unlinkTopics,
  updateTopicSummary,
} from "./graph-actions";

function TopicNodeView({ data, selected }: NodeProps<TopicGraphNode>) {
  const color =
    data.createdBy === "ai" ? "bg-amber-400" : "bg-sky-300 dark:bg-sky-400";
  const labelVisibility =
    data.showLabel || selected
      ? "opacity-90"
      : "opacity-0 group-hover:opacity-100";

  return (
    <div
      aria-label={data.title}
      className="group relative flex h-[18px] w-[18px] items-center justify-center"
    >
      <span
        aria-hidden="true"
        className={`border-background rounded-full border shadow-md transition ${color} ${selected ? "ring-primary/40 ring-2" : "group-hover:scale-125"}`}
        style={{ height: data.nodeSize, width: data.nodeSize }}
      />
      <span
        className={`text-foreground pointer-events-none absolute top-1/2 left-full ml-2 -translate-y-1/2 text-[11px] leading-none font-medium whitespace-nowrap transition-opacity ${labelVisibility}`}
      >
        {data.title}
      </span>
      <GraphNodeHandles />
    </div>
  );
}

const nodeTypes: NodeTypes = {
  topic: TopicNodeView,
};

function GraphNodeHandles() {
  const handleClass =
    "!size-2 !border-0 !bg-transparent !opacity-0 transition-opacity group-hover:!opacity-100";

  return (
    <>
      <Handle
        id="target-top"
        type="target"
        position={Position.Top}
        style={{ left: "38%" }}
        className={handleClass}
      />
      <Handle
        id="source-top"
        type="source"
        position={Position.Top}
        style={{ left: "62%" }}
        className={handleClass}
      />
      <Handle
        id="target-right"
        type="target"
        position={Position.Right}
        style={{ top: "38%" }}
        className={handleClass}
      />
      <Handle
        id="source-right"
        type="source"
        position={Position.Right}
        style={{ top: "62%" }}
        className={handleClass}
      />
      <Handle
        id="target-bottom"
        type="target"
        position={Position.Bottom}
        style={{ left: "38%" }}
        className={handleClass}
      />
      <Handle
        id="source-bottom"
        type="source"
        position={Position.Bottom}
        style={{ left: "62%" }}
        className={handleClass}
      />
      <Handle
        id="target-left"
        type="target"
        position={Position.Left}
        style={{ top: "38%" }}
        className={handleClass}
      />
      <Handle
        id="source-left"
        type="source"
        position={Position.Left}
        style={{ top: "62%" }}
        className={handleClass}
      />
    </>
  );
}

export function KnowledgeGraph({
  topics,
  relations,
  threads,
  userEmail,
}: {
  topics: GraphTopic[];
  relations: GraphRelation[];
  threads: GraphThread[];
  userEmail: string;
}) {
  const [initialGraph] = useState(() => buildGraph(topics, relations));
  const [nodes, setNodes, onNodesChange] = useNodesState<GraphNode>(
    initialGraph.seedNodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<GraphEdge>(
    initialGraph.edges,
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(
    null,
  );
  const [linkMode, setLinkMode] = useState(false);
  const layoutAnimationFrame = useRef<number | null>(null);
  const simulation = useRef<ReturnType<typeof createGraphSimulation> | null>(
    null,
  );
  const draggedNode = useRef<string | null>(null);

  const startSimulation = useCallback(() => {
    if (layoutAnimationFrame.current !== null) return;
    const tick = () => {
      layoutAnimationFrame.current = null;
      if (!simulation.current) return;
      const { positions, active } = simulation.current.tick();
      setEdges((currentEdges) => orientGraphEdges(currentEdges, positions));
      setNodes((currentNodes) =>
        currentNodes.map((node) => {
          if (node.id === draggedNode.current || node.dragging) return node;
          const position = positions.get(node.id);
          return position ? { ...node, position } : node;
        }),
      );
      if (active) layoutAnimationFrame.current = requestAnimationFrame(tick);
    };
    layoutAnimationFrame.current = requestAnimationFrame(tick);
  }, [setEdges, setNodes]);

  useEffect(() => {
    simulation.current = createGraphSimulation(
      initialGraph.seedNodes,
      initialGraph.edges,
    );
    startSimulation();
    return () => {
      if (layoutAnimationFrame.current !== null) {
        cancelAnimationFrame(layoutAnimationFrame.current);
        layoutAnimationFrame.current = null;
      }
      simulation.current = null;
    };
  }, [initialGraph, startSimulation]);

  const onNodeDragStart = useCallback<OnNodeDrag<GraphNode>>(
    (_event, node) => {
      draggedNode.current = node.id;
      simulation.current?.pin(node.id, node.position);
      startSimulation();
    },
    [startSimulation],
  );

  const onNodeDrag = useCallback<OnNodeDrag<GraphNode>>(
    (_event, node) => {
      simulation.current?.move(node.id, node.position);
      startSimulation();
    },
    [startSimulation],
  );

  const selectedTopic =
    topics.find((topic) => topic.id === selectedTopicId) ?? null;
  const selectedRelation =
    relations.find((relation) => relation.id === selectedRelationId) ?? null;

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: GraphNode) => {
      setSelectedTopicId(node.id);
      setSelectedRelationId(null);
    },
    [],
  );

  const onEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: GraphEdge) => {
      if (!edge.id.startsWith("related:")) return;
      setSelectedTopicId(null);
      setSelectedRelationId(edge.id.slice("related:".length));
    },
    [],
  );

  const onPaneClick = useCallback(() => {
    setSelectedTopicId(null);
    setSelectedRelationId(null);
  }, []);

  const onConnect: OnConnect = useCallback(
    (connection: Connection) => {
      if (!linkMode || !connection.source || !connection.target) return;
      if (connection.source === connection.target) {
        toast.error("Connect two different topics.");
        return;
      }
      void linkTopics({
        sourceId: connection.source,
        targetId: connection.target,
      }).then((result) => {
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setLinkMode(false);
        toast.success("Topics connected.");
      });
    },
    [linkMode],
  );

  const onNodeDragStop = useCallback<OnNodeDrag<GraphNode>>(
    (_event, node) => {
      simulation.current?.release(node.id, node.position);
      draggedNode.current = null;
      startSimulation();
      void saveTopicPosition({
        topicId: node.id,
        x: node.position.x,
        y: node.position.y,
      }).then((result) => {
        if (!result.ok) toast.error(result.error);
      });
    },
    [startSimulation],
  );

  return (
    <main className="bg-background flex min-h-dvh flex-col lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">Crystal</h1>
          <p className="text-muted-foreground truncate text-xs">
            Your learning graph{userEmail ? ` · ${userEmail}` : ""}
          </p>
        </div>
        <nav
          className="flex flex-wrap items-center gap-2"
          aria-label="Main navigation"
        >
          <Button
            type="button"
            size="sm"
            variant={linkMode ? "secondary" : "outline"}
            onClick={() => setLinkMode((active) => !active)}
            aria-pressed={linkMode}
          >
            {linkMode ? "Cancel linking" : "Link topics"}
          </Button>
          <Link
            href="/settings/api-keys"
            className="border-border hover:bg-muted inline-flex h-7 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors"
          >
            API keys
          </Link>
          <Link
            href="/settings/billing"
            className="border-border hover:bg-muted inline-flex h-7 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors"
          >
            Billing
          </Link>
          <Link
            href="/settings/data"
            className="border-border hover:bg-muted inline-flex h-7 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors"
          >
            Data
          </Link>
          <form action={createUnplacedThread}>
            <Button type="submit" size="sm">
              New thread
            </Button>
          </form>
          <form action={signOut}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </nav>
      </header>

      {linkMode && (
        <p className="bg-secondary/50 border-b px-4 py-2 text-center text-xs sm:px-6">
          Drag from one topic&apos;s handle to another to connect them.
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section
          className="relative min-h-[58vh] flex-1 lg:min-h-0"
          aria-label="Interactive learning graph"
        >
          <div className="absolute inset-0">
            <ReactFlow<GraphNode, GraphEdge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={onNodeClick}
              onEdgeClick={onEdgeClick}
              onPaneClick={onPaneClick}
              onNodeDragStart={onNodeDragStart}
              onNodeDrag={onNodeDrag}
              onNodeDragStop={onNodeDragStop}
              onConnect={onConnect}
              nodesConnectable={linkMode}
              nodesDraggable
              edgesFocusable={false}
              edgesReconnectable={false}
              fitView
              fitViewOptions={{ padding: 0.25, maxZoom: 1.25 }}
              minZoom={0.15}
              maxZoom={2}
              style={{ backgroundColor: "var(--background)" }}
              defaultEdgeOptions={{ type: "default" }}
            >
              <Controls position="bottom-left" />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                nodeColor={() => "#a8a2d8"}
              />
            </ReactFlow>
          </div>
          {topics.length === 0 && (
            <div className="bg-background/90 pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 rounded-full border px-4 py-2 text-center text-xs shadow-sm">
              Your map starts with you. Add a topic in the panel to begin.
            </div>
          )}
        </section>

        <aside className="bg-background w-full shrink-0 border-t lg:w-[330px] lg:border-t-0 lg:border-l">
          <TopicInspector
            key={`${selectedTopic?.id ?? "root"}:${selectedRelation?.id ?? ""}`}
            topic={selectedTopic}
            selectedRelation={selectedRelation}
            topics={topics}
            relations={relations}
            threads={threads}
            onClearRelation={() => setSelectedRelationId(null)}
          />
        </aside>
      </div>
    </main>
  );
}

function TopicInspector({
  topic,
  selectedRelation,
  topics,
  relations,
  threads,
  onClearRelation,
}: {
  topic: GraphTopic | null;
  selectedRelation: GraphRelation | null;
  topics: GraphTopic[];
  relations: GraphRelation[];
  threads: GraphThread[];
  onClearRelation: () => void;
}) {
  const [title, setTitle] = useState(topic?.title ?? "");
  const [summary, setSummary] = useState(topic?.summary ?? "");
  const [newTitle, setNewTitle] = useState("");
  const [targetId, setTargetId] = useState("");
  const [pending, setPending] = useState(false);

  const sourceTopic = selectedRelation
    ? topics.find((item) => item.id === selectedRelation.source_topic_id)
    : null;
  const targetTopic = selectedRelation
    ? topics.find((item) => item.id === selectedRelation.target_topic_id)
    : null;

  const linkableTopics = topic
    ? topics.filter((candidate) => {
        if (candidate.id === topic.id) return false;
        return !relations.some(
          (relation) =>
            (relation.source_topic_id === topic.id &&
              relation.target_topic_id === candidate.id) ||
            (relation.target_topic_id === topic.id &&
              relation.source_topic_id === candidate.id),
        );
      })
    : [];
  const visibleThreads = threadsForTopic(threads, topic?.id ?? null);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newTitle.trim().length === 0) return;
    setPending(true);
    try {
      const result = await createTopic({
        title: newTitle,
        parentId: topic?.id ?? null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setNewTitle("");
      toast.success(topic ? "Subtopic created." : "Topic created.");
    } finally {
      setPending(false);
    }
  }

  async function rename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic) return;
    setPending(true);
    try {
      const result = await renameTopic({ topicId: topic.id, title });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Topic renamed.");
    } finally {
      setPending(false);
    }
  }

  async function saveSummary(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic) return;
    setPending(true);
    try {
      const result = await updateTopicSummary({
        topicId: topic.id,
        summary,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Topic summary saved.");
    } finally {
      setPending(false);
    }
  }

  async function removeTopic() {
    if (!topic) return;
    const confirmed = window.confirm(
      `Delete “${topic.title}” and its subtopics? Saved threads will be kept and become unplaced.`,
    );
    if (!confirmed) return;
    setPending(true);
    try {
      const result = await deleteTopic(topic.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Topic and subtopics deleted. Threads were kept.");
    } finally {
      setPending(false);
    }
  }

  async function addLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic || !targetId) return;
    setPending(true);
    try {
      const result = await linkTopics({ sourceId: topic.id, targetId });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setTargetId("");
      toast.success("Related topics linked.");
    } finally {
      setPending(false);
    }
  }

  async function removeLink() {
    if (!selectedRelation) return;
    setPending(true);
    try {
      const result = await unlinkTopics(selectedRelation.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onClearRelation();
      toast.success("Topic link removed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-5 p-4 sm:p-5">
      {selectedRelation ? (
        <>
          <div>
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Related topics
            </p>
            <h2 className="mt-1 text-lg font-semibold">Connection</h2>
            <p className="text-muted-foreground mt-2 text-sm">
              {sourceTopic?.title ?? "Topic"} ↔ {targetTopic?.title ?? "Topic"}
            </p>
          </div>
          <Button
            type="button"
            variant="destructive"
            onClick={removeLink}
            disabled={pending}
          >
            Remove connection
          </Button>
        </>
      ) : (
        <>
          <div>
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              {topic ? "Topic" : "Your root node"}
            </p>
            <h2 className="mt-1 text-lg font-semibold">
              {topic?.title ?? "YOU"}
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              {topic
                ? "Build a branch by adding subtopics, or connect it to another idea."
                : "Every new idea starts here. Create a topic to begin your map."}
            </p>
          </div>

          {topic && (
            <>
              <form onSubmit={rename} className="grid gap-2">
                <Label htmlFor="rename-topic">Rename topic</Label>
                <Input
                  id="rename-topic"
                  value={title}
                  maxLength={120}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={pending}
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={pending || !title.trim()}
                >
                  Save name
                </Button>
              </form>

              <form onSubmit={saveSummary} className="grid gap-2">
                <Label htmlFor="topic-summary">Summary and notes</Label>
                <textarea
                  id="topic-summary"
                  className="border-input focus-visible:ring-ring min-h-24 w-full resize-y rounded-lg border bg-transparent px-3 py-2 text-sm leading-5 outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-60"
                  value={summary}
                  maxLength={2000}
                  onChange={(event) => setSummary(event.target.value)}
                  placeholder="Add a short summary or your own notes for this topic."
                  disabled={pending}
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={pending || summary === topic.summary}
                >
                  Save summary
                </Button>
              </form>
            </>
          )}

          <form onSubmit={create} className="grid gap-2">
            <Label htmlFor="new-topic">
              {topic ? "Add a subtopic" : "Add a topic"}
            </Label>
            <Input
              id="new-topic"
              value={newTitle}
              maxLength={120}
              onChange={(event) => setNewTitle(event.target.value)}
              placeholder={topic ? "e.g. Photosynthesis" : "e.g. Biology"}
              disabled={pending}
            />
            <Button type="submit" disabled={pending || !newTitle.trim()}>
              {topic ? "Create subtopic" : "Create topic"}
            </Button>
          </form>

          {topic && (
            <>
              <section
                className="grid gap-2 border-t pt-4"
                aria-labelledby="node-threads-title"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 id="node-threads-title" className="text-sm font-semibold">
                    Threads in this topic
                  </h3>
                  <span className="text-muted-foreground text-xs">
                    {visibleThreads.length}
                  </span>
                </div>
                <form action={createThreadInTopic.bind(null, topic.id)}>
                  <Button type="submit" size="sm" className="w-full">
                    New thread in this topic
                  </Button>
                </form>
                <ThreadList
                  threads={visibleThreads}
                  emptyText="No threads for this topic yet."
                />
              </section>

              <form onSubmit={addLink} className="grid gap-2">
                <Label htmlFor="related-topic">Link a related topic</Label>
                <select
                  id="related-topic"
                  className="border-input bg-background focus-visible:ring-ring h-9 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2"
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  disabled={pending || linkableTopics.length === 0}
                >
                  <option value="">
                    {linkableTopics.length === 0
                      ? "No other topics available"
                      : "Choose a topic"}
                  </option>
                  {linkableTopics.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.title}
                    </option>
                  ))}
                </select>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={pending || !targetId}
                >
                  Create link
                </Button>
              </form>

              <div className="border-t pt-4">
                <Button
                  type="button"
                  variant="destructive"
                  className="w-full"
                  onClick={removeTopic}
                  disabled={pending}
                >
                  Delete topic
                </Button>
              </div>
            </>
          )}

          {!topic && (
            <section
              className="grid gap-2 border-t pt-4"
              aria-labelledby="unplaced-threads-title"
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="unplaced-threads-title"
                  className="text-sm font-semibold"
                >
                  Unplaced threads
                </h3>
                <span className="text-muted-foreground text-xs">
                  {visibleThreads.length}
                </span>
              </div>
              <form action={createUnplacedThread}>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  className="w-full"
                >
                  New thread from scratch
                </Button>
              </form>
              <ThreadList
                threads={visibleThreads}
                emptyText="No unplaced threads."
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ThreadList({
  threads,
  emptyText,
}: {
  threads: GraphThread[];
  emptyText: string;
}) {
  if (threads.length === 0) {
    return <p className="text-muted-foreground py-2 text-xs">{emptyText}</p>;
  }

  return (
    <ul className="grid gap-1">
      {threads.map((thread) => (
        <li key={thread.id}>
          <Link
            href={`/threads/${thread.id}`}
            className="hover:bg-muted block rounded-lg px-3 py-2 transition-colors"
          >
            <span className="block truncate text-sm font-medium">
              {thread.title}
            </span>
            <span className="text-muted-foreground mt-1 block text-xs">
              {thread.phase === "awaiting_explanation"
                ? "Waiting for your explanation"
                : "Tutoring"}
              {" · "}
              {thread.updated_at.slice(0, 10)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
