import IconButton from "@atlaskit/button/icon/button";
import SectionMessage from "@atlaskit/section-message";
import { ComponentIcon, RefreshIcon } from "@/lib/icons";
import { errorMessage } from "@/services/workspace";
import { DisplayMenu } from "../DisplayMenu";
import { defaultStoryModel, type useLocalModels } from "./useStoryReview";

type Models = ReturnType<typeof useLocalModels>;

export const ModelPicker = ({
  models,
  model,
  choose,
  disabled,
}: {
  models: Models;
  model: string;
  choose: (model: string) => void;
  disabled: boolean;
}) => (
  <div className="inline-flex items-center gap-1">
    {models.data?.length ? (
      <DisplayMenu
        label="Choose local model"
        icon={ComponentIcon}
        value={model}
        options={models.data.map((m) => ({
          value: m.name,
          label: m.name,
          description: `${(m.bytes / 1e9).toFixed(1)} GB${m.vision ? " · Supports images" : ""}`,
        }))}
        onChange={choose}
        disabled={disabled}
      />
    ) : (
      <span className="text-sm text-muted-foreground">
        {models.isFetching ? "Loading models…" : "Local model offline"}
      </span>
    )}
    <IconButton
      icon={RefreshIcon}
      label="Refresh model list"
      appearance="subtle"
      isDisabled={disabled || models.isFetching}
      onClick={() => void models.refetch()}
    />
  </div>
);

export const ModelNotice = ({ models }: { models: Models }) =>
  models.error || (!models.isPending && !models.data.length) ? (
    <SectionMessage appearance="warning" title="No local model available">
      {models.error
        ? errorMessage(models.error)
        : `Run ollama pull ${defaultStoryModel} to install a local chat model. Refresh the list when the download finishes.`}
    </SectionMessage>
  ) : null;
