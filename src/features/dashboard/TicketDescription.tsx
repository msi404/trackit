import Button from "@atlaskit/button/default/button";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import Heading from "@atlaskit/heading";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FileIcon, ImageIcon } from "@/lib/icons";
import type { TicketDetails } from "@/types/workspace";
import { FormattedText } from "./FormattedText";
import { ImagePreview } from "./ImagePreview";
import { ProfileAvatar } from "./ProfileAvatar";
import { JiraLink } from "./TicketContext";

const DescriptionFallback = ({ text }: { text?: string | null }) => (
  <p dir="auto">{text || "No description available."}</p>
);
const useDescriptionPreview = () => {
  const content = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > 410);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const toggle = () => {
    if (expanded)
      content.current?.closest("section")?.scrollIntoView?.({ block: "start" });
    setExpanded(!expanded);
  };
  return { content, long, expanded, toggle };
};

export const DescriptionPreview = ({
  children,
  heading,
}: {
  children: ReactNode;
  heading: "h2" | "h3";
}) => {
  const id = useId();
  const { content, long, expanded, toggle } = useDescriptionPreview();
  return (
    <section className="ticket-description scroll-mt-4">
      <Heading as={heading} size="small">
        Description
      </Heading>
      <div
        id={id}
        className="ticket-document"
        data-collapsed={long && !expanded}
      >
        <div ref={content} className="ticket-prose">
          {children}
        </div>
      </div>
      {long && (
        <Button
          appearance="subtle"
          spacing="compact"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={toggle}
        >
          {expanded ? "Show less" : "Show full description"}
        </Button>
      )}
    </section>
  );
};

export const TicketDescription = ({ details }: { details: TicketDetails }) => (
  <DescriptionPreview heading="h2">
    <FormattedText
      document={details.document}
      fallback={<DescriptionFallback text={details.description} />}
    />
  </DescriptionPreview>
);

const added = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
export const Attachments = ({
  issue,
  files,
}: {
  issue: string;
  files: NonNullable<TicketDetails["attachments"]>;
}) => {
  const [images, filter] = useState(false);
  const [selected, select] = useState<string>();
  const pictures = files.filter((file) => file.image);
  const index = pictures.findIndex((file) => file.id === selected);
  const visible = images ? pictures : files;
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center gap-2">
        <Heading size="small" as="h2">
          Attachments
        </Heading>
        <span className="ml-auto text-xs">
          <JiraLink issue={issue} label="View in Jira" />
        </span>
        {pictures.length > 0 && (
          <div className="flex rounded-md bg-muted p-0.5">
            <Button
              appearance="subtle"
              spacing="compact"
              isSelected={!images}
              onClick={() => filter(false)}
            >
              All
            </Button>
            <Button
              appearance="subtle"
              spacing="compact"
              isSelected={images}
              onClick={() => filter(true)}
              aria-label="Images only"
            >
              <ImageIcon label="" />
            </Button>
          </div>
        )}
      </div>
      <div className="linked-work ticket-files">
        <DynamicTableStateless
          label="Attachments"
          isFixedSize
          totalRows={visible.length}
          head={{
            cells: [
              { key: "name", content: "Name" },
              { key: "date", content: "Date added", width: 22 },
              { key: "author", content: "Added by", width: 16 },
            ],
          }}
          rows={visible.map((file) => {
            const Icon = file.image ? ImageIcon : FileIcon;
            return {
              key: file.id,
              cells: [
                {
                  content: (
                    <div className="flex items-center gap-2">
                      <Icon label={file.image ? "Image" : "File"} />
                      {file.image ? (
                        <Pressable
                          data-link="preview"
                          aria-label={`Preview ${file.name}`}
                          onClick={() => select(file.id)}
                        >
                          <bdi>{file.name}</bdi>
                        </Pressable>
                      ) : (
                        <bdi>{file.name}</bdi>
                      )}
                    </div>
                  ),
                },
                {
                  content: file.created ? (
                    <time dateTime={file.created}>
                      {added.format(new Date(file.created))}
                    </time>
                  ) : (
                    "—"
                  ),
                },
                {
                  content: file.author ? (
                    <Tooltip content={file.author} tag="span">
                      <span className="inline-flex align-middle">
                        <ProfileAvatar
                          name={file.author}
                          kind="uploaders"
                          size="small"
                          id={file.id}
                        />
                        <span className="sr-only">{file.author}</span>
                      </span>
                    </Tooltip>
                  ) : (
                    "—"
                  ),
                },
              ],
            };
          })}
        />
      </div>
      {index >= 0 && (
        <ImagePreview
          issue={issue}
          pictures={pictures}
          index={index}
          select={select}
          close={() => select(undefined)}
        />
      )}
    </section>
  );
};
