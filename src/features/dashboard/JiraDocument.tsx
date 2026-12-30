import { defaultSchema } from "@atlaskit/adf-schema/schema-default";
import { DOMSerializer } from "@atlaskit/editor-prosemirror/model";
import { useLayoutEffect, useRef } from "react";
import type { TicketDetails } from "@/types/workspace";

type DocumentValue = NonNullable<TicketDetails["document"]>;
const serializer = DOMSerializer.fromSchema(defaultSchema);

// Only Rust-filtered ADF enters this container. The schema creates DOM nodes
// and text directly, so text that looks like markup remains literal.
const useDocumentContent = (value: DocumentValue) => {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const doc = defaultSchema.nodeFromJSON(value);
    root.current?.replaceChildren(serializer.serializeFragment(doc.content));
  }, [value]);
  return root;
};
const JiraDocument = ({ value }: { value: DocumentValue }) => {
  const root = useDocumentContent(value);
  return <div className="jira-document" ref={root} />;
};
export default JiraDocument;
