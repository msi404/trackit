import { defaultSchema } from "@atlaskit/adf-schema/schema-default";
import { DOMSerializer } from "@atlaskit/editor-prosemirror/model";
import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import type { TicketDetails } from "@/types/workspace";
import "./jira-document.css";

type DocumentValue = NonNullable<TicketDetails["document"]>;
const base = DOMSerializer.fromSchema(defaultSchema);
// The media nodes carry only checked attachment IDs. React owns all loading,
// preview controls and errors at the positions supplied by the document.
const serializer = new DOMSerializer(
  {
    ...base.nodes,
    mediaSingle: () => ["div", { class: "jira-media" }, 0],
    mediaGroup: () => ["div", { class: "jira-media" }, 0],
    media: (node) => ["span", { "data-picture": node.attrs.id }],
    mediaInline: (node) => ["span", { "data-picture": node.attrs.id }],
  },
  base.marks,
);

// Only Rust-filtered ADF enters this container. The schema creates DOM nodes
// and text directly, so text that looks like markup remains literal.
const useDocumentContent = (value: DocumentValue) => {
  const root = useRef<HTMLDivElement>(null);
  const { nodes, slots } = useMemo(() => {
    const doc = defaultSchema.nodeFromJSON(value);
    const fragment = serializer.serializeFragment(doc.content);
    return {
      nodes: Array.from(fragment.childNodes),
      slots: Array.from(
        fragment.querySelectorAll<HTMLElement>("[data-picture]"),
      ),
    };
  }, [value]);
  useLayoutEffect(() => {
    root.current?.replaceChildren(...nodes);
  }, [nodes]);
  return { root, slots };
};
const JiraDocument = ({
  value,
  renderImage,
}: {
  value: DocumentValue;
  renderImage?: (id: string) => ReactNode;
}) => {
  const { root, slots } = useDocumentContent(value);
  return (
    <>
      <div className="jira-document" ref={root} />
      {renderImage &&
        slots.map((slot, index) =>
          createPortal(
            renderImage(slot.dataset.picture ?? ""),
            slot,
            String(index),
          ),
        )}
    </>
  );
};
export default JiraDocument;
