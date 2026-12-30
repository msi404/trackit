import {
  Background,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import type { ReactNode } from "react";
import { SyncNotice } from "@/features/onboarding/RefreshStatus";
import { useTicketTree, useTreeExplorer } from "./useTicketTree";
import "@xyflow/react/base.css";
import "./tree.css";
import IconButton from "@atlaskit/button/icon/button";
import Select from "@atlaskit/select";
import Tooltip from "@atlaskit/tooltip";
import { FitIcon, UndoIcon, ZoomInIcon, ZoomOutIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import type { TreeNode } from "./layout";
import { TreeCard } from "./TreeCard";
import { TreeDetails } from "./TreeDetails";
import { VisitSelection } from "./useVisitTimeline";
import { fit } from "./viewport";

const nodeTypes = { card: TreeCard };
const minimapColor = (node: TreeNode) =>
  node.data.kind === "related"
    ? "var(--ds-border-discovery)"
    : "var(--ds-border-brand)";

const ZoomControls = ({
  reset,
  hasMoves,
}: {
  reset: () => void;
  hasMoves: boolean;
}) => {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="flex items-center gap-1">
      <Tooltip content="Reset layout">
        <IconButton
          label="Reset layout"
          appearance="subtle"
          icon={UndoIcon}
          isDisabled={!hasMoves}
          onClick={reset}
        />
      </Tooltip>
      <Tooltip content="Zoom out">
        <IconButton
          label="Zoom out"
          appearance="subtle"
          icon={ZoomOutIcon}
          onClick={() => void zoomOut()}
        />
      </Tooltip>
      <span className="w-11 text-center text-[13px] text-muted-foreground">
        {Math.round(zoom * 100)}%
      </span>
      <Tooltip content="Zoom in">
        <IconButton
          label="Zoom in"
          appearance="subtle"
          icon={ZoomInIcon}
          onClick={() => void zoomIn()}
        />
      </Tooltip>
      <Tooltip content="Fit all nodes">
        <IconButton
          label="Fit all nodes"
          appearance="subtle"
          icon={FitIcon}
          onClick={() => void fitView(fit)}
        />
      </Tooltip>
    </div>
  );
};

const TreeExplorer = ({
  ticket,
  choose,
  children,
}: {
  ticket: Ticket;
  choose: (key: string) => void;
  children: ReactNode;
}) => {
  const {
    targets,
    jumpTo,
    resetLayout,
    moves,
    setDetails,
    edges,
    onNodeClick,
    showMinimap,
    viewport,
    pan,
    minZoom,
    details,
  } = useTreeExplorer(ticket);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        {children}
        <div className="min-w-40 flex-1 max-w-xs">
          <Select
            aria-label="Jump to a node"
            placeholder="Jump to a node"
            value={null}
            options={targets}
            maxMenuHeight={250}
            onChange={(option) => {
              if (option) jumpTo(option.value);
            }}
          />
        </div>
        <div className="ml-auto">
          <ZoomControls reset={resetLayout} hasMoves={moves.hasMoves} />
        </div>
      </div>
      <div className="tree-canvas">
        <VisitSelection value={setDetails}>
          <ReactFlow<TreeNode>
            aria-label={`Node view for ${ticket.key}`}
            nodes={moves.nodes}
            onNodesChange={moves.onNodesChange}
            onNodeDragStart={moves.onNodeDragStart}
            onNodeDragStop={moves.onNodeDragStop}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeClick={onNodeClick}
            nodeDragThreshold={4}
            selectionMode={SelectionMode.Partial}
            selectionKeyCode="Shift"
            multiSelectionKeyCode="Control"
            nodesConnectable={false}
            autoPanOnNodeFocus={false}
            selectNodesOnDrag={false}
            nodesFocusable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            zoomOnDoubleClick={false}
            attributionPosition={showMinimap ? "bottom-right" : "bottom-left"}
            viewport={viewport}
            onViewportChange={pan}
            minZoom={Math.min(minZoom, viewport.zoom)}
            maxZoom={2}
          >
            <Background gap={20} size={1.2} color="var(--ds-border)" />
            {showMinimap && (
              <MiniMap<TreeNode>
                position="bottom-left"
                width={118}
                height={90}
                pannable
                zoomable
                nodeColor={minimapColor}
                bgColor="var(--ds-surface)"
                maskColor="var(--ds-background-neutral-hovered)"
                maskStrokeColor="var(--ds-border-focused)"
              />
            )}
          </ReactFlow>
        </VisitSelection>
      </div>
      {details && (
        <TreeDetails
          leaf={details}
          close={() => setDetails(null)}
          choose={choose}
        />
      )}
    </>
  );
};

const TicketTree = () => {
  const { ticket, choose, options, detail } = useTicketTree();
  return (
    <ReactFlowProvider>
      <section className="panel tree-panel" aria-label="Node view">
        <TreeExplorer
          key={JSON.stringify([
            ticket.key,
            ticket.links.map((link) => link.key),
          ])}
          ticket={ticket}
          choose={choose}
        >
          <div className="min-w-48 flex-[2] max-w-lg">
            <Select
              aria-label="Choose ticket"
              options={options}
              value={options.find((option) => option.value === ticket.key)}
              onChange={(option) => {
                if (option) choose(option.value);
              }}
              placeholder="Find a ticket by key or title"
              maxMenuHeight={250}
            />
          </div>
        </TreeExplorer>
        <div className="flex flex-wrap justify-between gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <span>
            Drag a node to move · Alt-drag a branch · Shift-drag to select ·
            Drag canvas to pan
          </span>
          <span role="status">
            {detail.isFetching ? (
              <SyncNotice active />
            ) : detail.isError ? (
              "Showing saved ticket details."
            ) : (
              "Linked work is shown for context."
            )}
          </span>
        </div>
      </section>
    </ReactFlowProvider>
  );
};

export default TicketTree;
