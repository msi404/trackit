import Button from "@atlaskit/button/default/button";
import Heading from "@atlaskit/heading";
import { Pressable } from "@atlaskit/primitives/compiled";
import Spinner from "@atlaskit/spinner";
import { useEffect, useRef, useState } from "react";
import type { StoryDetail } from "@/services/planning";
import { FormattedText } from "../FormattedText";
import { ImagePreview, usePreview } from "../ImagePreview";
import { DescriptionPreview } from "../TicketDescription";

type Picture = StoryDetail["images"][number];
type PictureProps = { issue: string; file: Picture; open: () => void };

const LoadedPicture = ({
  issue,
  file,
  open,
  measure,
}: PictureProps & { measure: (ratio: number) => void }) => {
  const { src, failure, onError, retry, loading } = usePreview(issue, file.id);
  if (loading) return <Spinner label="Loading screenshot" />;
  if (failure)
    return (
      <span className="grid justify-items-center gap-2 p-3 text-sm text-muted-foreground">
        <bdi>{file.name}</bdi>
        {failure}
        <Button onClick={retry}>Try again</Button>
      </span>
    );
  return (
    <Pressable aria-label={`Preview ${file.name}`} onClick={open}>
      <img
        src={src}
        alt={file.name}
        onError={onError}
        onLoad={({ currentTarget: img }) =>
          measure(img.naturalWidth / img.naturalHeight)
        }
      />
    </Pressable>
  );
};

// Release large images outside the reading area and reserve their measured height.
const usePictureViewport = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const [ratio, measure] = useState(16 / 9);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting),
      { rootMargin: "400px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, near, ratio, measure };
};

const InlinePicture = (props: PictureProps) => {
  const { ref, near, ratio, measure } = usePictureViewport();
  return (
    <span
      className="story-picture"
      ref={ref}
      style={{ aspectRatio: String(ratio) }}
    >
      {near && <LoadedPicture {...props} measure={measure} />}
    </span>
  );
};

const StoryField = ({
  field,
  renderImage,
}: {
  field: StoryDetail["description"];
  renderImage: (id: string) => React.ReactNode;
}) => (
  <div className="story-prose">
    <FormattedText
      document={field.document}
      renderImage={renderImage}
      fallback={
        <p className="whitespace-pre-wrap" dir="auto">
          {field.text}
        </p>
      }
    />
  </div>
);

export const StoryContent = ({
  issue,
  data,
}: {
  issue: string;
  data: StoryDetail;
}) => {
  const [selected, select] = useState<string>();
  const index = data.images.findIndex((file) => file.id === selected);
  const others = data.images.filter((file) => !file.inline);
  const renderImage = (id: string) => {
    const file = data.images.find((item) => item.id === id);
    return (
      file && (
        <InlinePicture
          key={file.id}
          file={file}
          issue={issue}
          open={() => select(file.id)}
        />
      )
    );
  };
  return (
    <>
      {data.description.text || data.description.document?.content.length ? (
        <DescriptionPreview heading="h3" key={issue}>
          <StoryField field={data.description} renderImage={renderImage} />
        </DescriptionPreview>
      ) : null}
      {data.criteria.length > 0 && (
        <section className="story-block">
          <Heading as="h3" size="small">
            Acceptance criteria
          </Heading>
          {data.criteria.map((field) => (
            <StoryField
              key={field.text}
              field={field}
              renderImage={renderImage}
            />
          ))}
        </section>
      )}
      {others.length > 0 && (
        <section className="story-block">
          <Heading as="h3" size="small">
            Attached images
          </Heading>
          {others.map((file) => renderImage(file.id))}
        </section>
      )}
      {index >= 0 && (
        <ImagePreview
          issue={issue}
          pictures={data.images}
          index={index}
          select={select}
          close={() => select(undefined)}
        />
      )}
    </>
  );
};
