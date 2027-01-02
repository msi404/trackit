import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import ModalDialog, { ModalHeader, ModalTitle } from "@atlaskit/modal-dialog";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import Tooltip from "@atlaskit/tooltip";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@/lib/icons";
import { errorMessage, previewAttachment } from "@/services/workspace";
import { JiraLink } from "./TicketContext";
import "./preview.css";

type Pictures = { id: string; name: string }[];

const useImageZoom = () => {
  const canvas = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [width, setWidth] = useState<"fit" | "actual" | number>("fit");
  const center = useRef({ x: 0.5, y: 0.5 });
  const zoom = (factor: number) => {
    const view = canvas.current;
    const img = picture.current;
    if (!view || !img?.naturalWidth) return;
    center.current = {
      x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
      y: (view.scrollTop + view.clientHeight / 2) / view.scrollHeight,
    };
    const fit = Math.min(
      view.clientWidth,
      (view.clientHeight * img.naturalWidth) / img.naturalHeight,
    );
    const current = width === "fit" ? fit : img.clientWidth;
    const minimum = Math.min(fit / 4, img.naturalWidth / 4);
    setWidth(
      Math.min(
        Math.max(fit * 8, img.naturalWidth),
        Math.max(minimum, current * factor),
      ),
    );
  };
  useLayoutEffect(() => {
    const view = canvas.current;
    if (!view || width === "fit") return;
    view.scrollLeft =
      view.scrollWidth * center.current.x - view.clientWidth / 2;
    view.scrollTop =
      view.scrollHeight * center.current.y - view.clientHeight / 2;
  }, [width]);
  return {
    canvas,
    picture,
    width,
    zoom,
    toggle: () => {
      center.current = { x: 0.5, y: 0.5 };
      setWidth(width === "fit" ? "actual" : "fit");
    },
  };
};

export const usePreview = (issue: string, id: string) => {
  const [failed, setFailed] = useState(false);
  const image = useQuery({
    queryKey: ["jira", "attachment", issue, id],
    queryFn: () => previewAttachment(issue, id),
    staleTime: Infinity,
    retry: false,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });
  return {
    src: image.data?.src,
    reduced: image.data?.reduced,
    failure: failed
      ? "This file could not be displayed as an image."
      : image.error && errorMessage(image.error),
    onError: () => setFailed(true),
    retry: () => {
      setFailed(false);
      void image.refetch();
    },
    loading: image.isFetching,
  };
};

const PreviewContent = ({
  issue,
  file,
}: {
  issue: string;
  file: Pictures[number];
}) => {
  const { src, reduced, failure, onError, retry, loading } = usePreview(
    issue,
    file.id,
  );
  const { canvas, picture, width, zoom, toggle } = useImageZoom();
  const disabled = loading || !!failure;
  return (
    <>
      <div className="preview-canvas" ref={canvas} data-fit={width === "fit"}>
        {loading ? (
          <Spinner label="Loading image" size="large" />
        ) : failure ? (
          <SectionMessage appearance="warning" title="Preview unavailable">
            <p>{failure}</p>
            <Button appearance="subtle" onClick={retry}>
              Try again
            </Button>
          </SectionMessage>
        ) : (
          <img
            ref={picture}
            src={src}
            alt={file.name}
            onError={onError}
            style={{ width: typeof width === "number" ? width : undefined }}
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-6 py-3">
        <JiraLink issue={issue} label="View in Jira" />
        {reduced && !failure && (
          <span className="text-sm text-muted-foreground">Reduced preview</span>
        )}
        <div className="flex items-center gap-2">
          <Tooltip content="Zoom out">
            <IconButton
              appearance="subtle"
              label="Zoom out"
              icon={ZoomOutIcon}
              isDisabled={disabled}
              onClick={() => zoom(0.8)}
            />
          </Tooltip>
          <Tooltip content="Zoom in">
            <IconButton
              appearance="subtle"
              label="Zoom in"
              icon={ZoomInIcon}
              isDisabled={disabled}
              onClick={() => zoom(1.25)}
            />
          </Tooltip>
          <Button spacing="compact" isDisabled={disabled} onClick={toggle}>
            {width !== "fit"
              ? "Fit to window"
              : reduced
                ? "100% preview"
                : "Actual size"}
          </Button>
        </div>
      </div>
    </>
  );
};

export const ImagePreview = ({
  issue,
  pictures,
  index,
  select,
  close,
}: {
  issue: string;
  pictures: Pictures;
  index: number;
  select: (id: string) => void;
  close: () => void;
}) => {
  const file = pictures[index];
  return (
    <ModalDialog
      label="Image preview"
      width="calc(100vw - 48px)"
      onClose={close}
      shouldReturnFocus
    >
      <ModalHeader hasCloseButton closeButtonLabel="Close image preview">
        <ModalTitle>
          <bdi>{file.name}</bdi>
        </ModalTitle>
        {pictures.length > 1 && (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <IconButton
              appearance="subtle"
              icon={ChevronLeftIcon}
              label="Previous image"
              isDisabled={index === 0}
              onClick={() => select(pictures[index - 1].id)}
            />
            <span aria-live="polite" className="text-sm">
              {index + 1} of {pictures.length}
            </span>
            <IconButton
              appearance="subtle"
              icon={ChevronRightIcon}
              label="Next image"
              isDisabled={index === pictures.length - 1}
              onClick={() => select(pictures[index + 1].id)}
            />
          </div>
        )}
      </ModalHeader>
      <PreviewContent key={file.id} issue={issue} file={file} />
    </ModalDialog>
  );
};
