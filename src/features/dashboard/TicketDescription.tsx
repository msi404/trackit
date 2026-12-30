import Button from "@atlaskit/button/default/button";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import Heading from "@atlaskit/heading";
import Tooltip from "@atlaskit/tooltip";
import { useLayoutEffect, useRef, useState } from "react";
import { FileIcon, ImageIcon } from "@/lib/icons";
import type { TicketDetails } from "@/types/workspace";
import { FormattedText } from "./FormattedText";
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
  return { content, long, expanded, setExpanded };
};

export const TicketDescription = ({ details }: { details: TicketDetails }) => {
  const { content, long, expanded, setExpanded } = useDescriptionPreview();
  const plain = <DescriptionFallback text={details.description} />;
  return (
    <section className="ticket-description">
      <Heading as="h2" size="small">
        Description
      </Heading>
      <div className="ticket-document" data-collapsed={long && !expanded}>
        <div ref={content} className="ticket-prose">
          <FormattedText document={details.document} fallback={plain} />
        </div>
      </div>
      {long && (
        <Button
          appearance="subtle"
          spacing="compact"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : "Show full description"}
        </Button>
      )}
    </section>
  );
};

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
  const visible = files.filter((file) => !images || file.image);
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center gap-2">
        <Heading size="small" as="h2">
          Attachments
        </Heading>
        <span className="ml-auto text-xs">
          <JiraLink issue={issue} label="View in Jira" />
        </span>
        {files.some((file) => file.image) && (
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
                      <bdi>{file.name}</bdi>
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
    </section>
  );
};
