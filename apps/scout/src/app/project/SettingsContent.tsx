import {
  VscodeButton,
  VscodeCheckbox,
  VscodeFormHelper,
  VscodeLabel,
  VscodeTextfield,
} from "@vscode-elements/react-elements";
import { FC, useCallback, useRef, useState } from "react";

import type {
  BatchConfig,
  CachePolicy,
  GenerateConfig as GenerateConfigInput,
} from "@tsmono/inspect-common/types";
import { Modal } from "@tsmono/react/components";
import { STABLE_EMPTY_OBJECT } from "@tsmono/react/hooks";

import { ProjectConfigInput } from "../../types/api-types";
import { eventChecked, eventValue } from "../utils/formEvents";

import {
  KeyValueField,
  NumberField,
  SelectField,
  TextField,
} from "./components/FormFields";
import fieldStyles from "./components/FormFields.module.css";
import { filterNullValues, ownField } from "./configUtils";
import { useBatchConfig, useNestedConfig } from "./hooks/useNestedConfig";
import styles from "./SettingsContent.module.css";

// Maps each member of a generated string union to itself so TypeScript fails
// if a schema update adds or removes an option without updating the select list.
const exhaustiveOptions = <T extends string>(map: {
  [K in T]: K;
}): readonly T[] => Object.values<T>(map);

const LOG_LEVELS = exhaustiveOptions<
  NonNullable<ProjectConfigInput["log_level"]>
>({
  debug: "debug",
  http: "http",
  sandbox: "sandbox",
  info: "info",
  warning: "warning",
  error: "error",
  critical: "critical",
  notset: "notset",
});

const VERBOSITY_OPTIONS = exhaustiveOptions<
  NonNullable<GenerateConfigInput["verbosity"]>
>({
  low: "low",
  medium: "medium",
  high: "high",
});

const EFFORT_OPTIONS = exhaustiveOptions<
  NonNullable<GenerateConfigInput["effort"]>
>({
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
});

const REASONING_EFFORT_OPTIONS = exhaustiveOptions<
  NonNullable<GenerateConfigInput["reasoning_effort"]>
>({
  none: "none",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
});

const REASONING_SUMMARY_OPTIONS = exhaustiveOptions<
  NonNullable<GenerateConfigInput["reasoning_summary"]>
>({
  none: "none",
  concise: "concise",
  detailed: "detailed",
  auto: "auto",
});

const REASONING_HISTORY_OPTIONS = exhaustiveOptions<
  NonNullable<GenerateConfigInput["reasoning_history"]>
>({
  none: "none",
  all: "all",
  last: "last",
  auto: "auto",
});

// Same case-sensitive units as inspect_ai.model._cache._parse_expiry (digits only).
const CACHE_EXPIRY_PATTERN = /^\d+[smhDWMY]$/;

function validateCacheExpiry(value: string | null): string | null {
  if (!value) return null; // Empty is valid (will use default)
  if (CACHE_EXPIRY_PATTERN.test(value)) return null;
  return "Invalid format. Use a number followed by s, m, h, D, W, M, or Y (e.g., 30m, 24h, 7D, 1W, 1M, 1Y)";
}

export interface SettingsContentProps {
  config: Partial<ProjectConfigInput>;
  onChange: (updates: Partial<ProjectConfigInput>) => void;
  // The viewer shows plain text because of a setting outside scout.yaml.
  trustContentOverridden?: boolean;
}

export const SettingsContent: FC<SettingsContentProps> = ({
  config,
  onChange,
  trustContentOverridden = false,
}) => {
  const generateConfig: GenerateConfigInput =
    config.generate_config ?? STABLE_EMPTY_OBJECT;

  // Helper to update generate_config fields
  const updateGenerateConfig = useCallback(
    (updates: Partial<GenerateConfigInput>) => {
      const merged = {
        ...filterNullValues(generateConfig),
        ...updates,
      };

      // Filter out null values from the merged result
      const cleaned = filterNullValues(merged);

      // If no content remains, set generate_config to null
      const hasContent = Object.keys(cleaned).length > 0;

      onChange({
        generate_config: hasContent ? cleaned : null,
      });
    },
    [generateConfig, onChange]
  );

  // Cache config hook
  const cache = useNestedConfig<CachePolicy>(
    ownField(generateConfig, "cache"),
    useCallback(
      (value) => updateGenerateConfig({ cache: value }),
      [updateGenerateConfig]
    )
  );

  // Batch config hook
  const batch = useBatchConfig<BatchConfig>(
    ownField(generateConfig, "batch"),
    useCallback(
      (value) => updateGenerateConfig({ batch: value }),
      [updateGenerateConfig]
    )
  );

  // Refs for scrolling options into view when enabled
  const cacheOptionsRef = useRef<HTMLDivElement>(null);
  const batchOptionsRef = useRef<HTMLDivElement>(null);

  // Helper to scroll parent container to bottom by finding scrollable ancestor
  const scrollToBottom = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    // Find scrollable parent by checking overflow property
    let scrollContainer = element.parentElement;
    while (scrollContainer) {
      const overflow = getComputedStyle(scrollContainer).overflowY;
      if (overflow === "auto" || overflow === "scroll") {
        scrollContainer.scrollTo({
          top: scrollContainer.scrollHeight,
          behavior: "smooth",
        });
        return;
      }
      scrollContainer = scrollContainer.parentElement;
    }
  }, []);

  // Handle scroll after cache is enabled (called from checkbox handler)
  const handleCacheEnabled = useCallback(() => {
    // Delay scroll to not interfere with focus
    setTimeout(() => {
      scrollToBottom(cacheOptionsRef.current);
    }, 150);
  }, [scrollToBottom]);

  // Handle scroll after batch is enabled (called from checkbox handler)
  const handleBatchEnabled = useCallback(() => {
    // Delay scroll to not interfere with focus
    setTimeout(() => {
      scrollToBottom(batchOptionsRef.current);
    }, 150);
  }, [scrollToBottom]);

  // ===== General Section Helpers =====

  // Tags field - use local state to allow typing commas/spaces freely
  // but also update config on input so Ctrl+S saves correctly
  const [tagsText, setTagsText] = useState(() =>
    Array.isArray(config.tags) ? config.tags.join(", ") : ""
  );

  // Sync local state when config changes externally (e.g., after save).
  // Only when the parsed tags differ, so the cursor doesn't jump while typing.
  const [syncedTags, setSyncedTags] = useState(config.tags);
  if (config.tags !== syncedTags) {
    setSyncedTags(config.tags);
    const configParsed = Array.isArray(config.tags) ? config.tags : [];
    if (JSON.stringify(parseTags(tagsText)) !== JSON.stringify(configParsed)) {
      setTagsText(configParsed.join(", "));
    }
  }

  const handleTagsInput = (value: string) => {
    setTagsText(value);
    // Also update config immediately so Ctrl+S works
    const tags = parseTags(value);
    onChange({ tags: tags.length > 0 ? tags : null });
  };

  const shuffleEnabled =
    config.shuffle !== null && config.shuffle !== undefined;
  const shuffleSeed =
    typeof config.shuffle === "number" ? config.shuffle : null;

  const handleShuffleToggle = (enabled: boolean) => {
    onChange({ shuffle: enabled ? true : null });
  };

  const handleShuffleSeedChange = (value: string) => {
    const num = parseInt(value, 10);
    onChange({ shuffle: isNaN(num) ? true : num });
  };

  return (
    <>
      {/* ===== LOCATIONS SECTION ===== */}
      <div id="locations" className={styles.section}>
        <div className={styles.sectionHeader}>Locations</div>

        <TextField
          id="field-transcripts"
          label="Transcripts"
          helper="Transcripts to scan (filesystem, S3 bucket, etc.)"
          value={config.transcripts}
          onChange={(v) => onChange({ transcripts: v })}
          placeholder="Path to transcripts"
        />

        <TextField
          id="field-scans"
          label="Scans"
          helper="Location to write scan results (filesystem, S3 bucket, etc.)"
          value={config.scans}
          onChange={(v) => onChange({ scans: v })}
          placeholder="Path to scans output"
        />
      </div>

      {/* ===== FILTERING SECTION ===== */}
      <div id="scanning" className={styles.section}>
        <div className={styles.sectionHeader}>Scanning</div>

        <div className={fieldStyles.field}>
          <VscodeLabel>Filter</VscodeLabel>
          <VscodeFormHelper>
            SQL WHERE clause(s) for filtering transcripts. This will constrain
            any scan done within the project (i.e. filters applied to individual
            scans will be AND combined with this filter).
          </VscodeFormHelper>
          <VscodeTextfield
            id="field-filter"
            value={
              Array.isArray(config.filter)
                ? config.filter.join("; ")
                : (config.filter ?? "")
            }
            onInput={(e) =>
              onChange({
                filter: eventValue(e) || undefined,
              })
            }
            placeholder="Filter expression"
            spellCheck={false}
            autocomplete="off"
          />
        </div>

        <NumberField
          id="field-limit"
          label="Limit"
          helper="Limit the number of transcripts processed per scanner"
          value={config.limit}
          onChange={(v) => onChange({ limit: v })}
          placeholder="No limit"
        />

        <div className={fieldStyles.field}>
          <VscodeLabel>Shuffle</VscodeLabel>
          <VscodeFormHelper>
            Shuffle the order of transcripts (optionally specify a seed)
          </VscodeFormHelper>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <VscodeCheckbox
              id="field-shuffle"
              checked={shuffleEnabled}
              onChange={(e) => handleShuffleToggle(eventChecked(e))}
            >
              Enabled
            </VscodeCheckbox>
            {shuffleEnabled && (
              <VscodeTextfield
                id="field-shuffle-seed"
                type="number"
                value={shuffleSeed?.toString() ?? ""}
                onInput={(e) => handleShuffleSeedChange(eventValue(e))}
                placeholder="Seed (optional)"
                spellCheck={false}
                autocomplete="off"
              />
            )}
          </div>
        </div>
      </div>

      {/* ===== CONCURRENCY SECTION ===== */}
      <div id="concurrency" className={styles.section}>
        <div className={styles.sectionHeader}>Concurrency</div>

        <NumberField
          id="field-max-transcripts"
          label="Max Transcripts"
          helper="Maximum number of transcripts to process concurrently (default: 25)"
          value={config.max_transcripts}
          onChange={(v) => onChange({ max_transcripts: v })}
          placeholder="25"
        />

        <NumberField
          id="field-max-processes"
          label="Max Processes"
          helper="Maximum number of concurrent processes for multiprocessing (default: 4)"
          value={config.max_processes}
          onChange={(v) => onChange({ max_processes: v })}
          placeholder="4"
        />
      </div>

      {/* ===== MISCELLANEOUS SECTION ===== */}
      <div id="miscellaneous" className={styles.section}>
        <div className={styles.sectionHeader}>Miscellaneous</div>

        <div className={fieldStyles.field}>
          <VscodeLabel>Tags</VscodeLabel>
          <VscodeFormHelper>
            One or more tags to apply to scans (comma-separated)
          </VscodeFormHelper>
          <VscodeTextfield
            id="field-tags"
            value={tagsText}
            onInput={(e) => handleTagsInput(eventValue(e))}
            placeholder="tag1, tag2, tag3"
            spellCheck={false}
            autocomplete="off"
          />
        </div>

        <KeyValueField
          id="field-metadata"
          label="Metadata"
          helper="Key/value pairs to apply to scans (one per line)"
          value={config.metadata}
          onChange={(v) => onChange({ metadata: v })}
          placeholder="key=value"
        />

        <SelectField
          id="field-log-level"
          label="Log Level"
          helper="Level for logging to the console (default: warning)"
          value={config.log_level}
          options={LOG_LEVELS}
          onChange={(v) => onChange({ log_level: v })}
          defaultLabel="Default (warning)"
        />
      </div>

      {/* ===== VIEWER SECTION ===== */}
      <div id="viewer" className={styles.section}>
        <div className={styles.sectionHeader}>Viewer</div>

        <TrustContentField
          trusted={config.trust_content !== false}
          overridden={trustContentOverridden}
          onChange={(trusted) =>
            // Trusted is the default, so it's recorded by removing the key.
            onChange({ trust_content: trusted ? null : false })
          }
        />
      </div>

      {/* ===== MODEL SECTION ===== */}
      <div id="model" className={styles.section}>
        <div className={styles.sectionHeader}>Model</div>
        <VscodeFormHelper style={{ marginBottom: "-5px" }}>
          Model configuration specifies the defaults for the model used by the
          LLM scanner, as well as the model returned by calls to{" "}
          <code>get_model()</code> in custom scanners.
        </VscodeFormHelper>

        <TextField
          id="field-model"
          label="Model"
          helper="Default model for LLM scanning (scanners can override as required)"
          value={config.model}
          onChange={(v) => onChange({ model: v })}
          placeholder="e.g., openai/gpt-5.4"
        />

        <TextField
          id="field-model-base-url"
          label="Model Base URL"
          helper="Base URL for communicating with the model API"
          value={config.model_base_url}
          onChange={(v) => onChange({ model_base_url: v })}
          placeholder="API base URL"
        />

        <KeyValueField
          id="field-model-args"
          label="Model Args"
          helper="Model creation args (key=value per line, or path to config file)"
          value={config.model_args}
          allowPath
          onChange={(v) => onChange({ model_args: v })}
          placeholder="key=value or /path/to/config.yaml"
        />
      </div>

      {/* ===== CONNECTION SECTION ===== */}
      <div id="connection" className={styles.section}>
        <div className={styles.sectionHeader}>Connection</div>

        <NumberField
          id="field-max-connections"
          label="Max Connections"
          helper="Maximum concurrent connections to Model API (defaults to max_transcripts)"
          value={generateConfig.max_connections}
          onChange={(v) => updateGenerateConfig({ max_connections: v })}
          placeholder="Default"
        />

        <NumberField
          id="field-max-retries"
          label="Max Retries"
          helper="Maximum number of times to retry request (defaults to unlimited)"
          value={generateConfig.max_retries}
          onChange={(v) => updateGenerateConfig({ max_retries: v })}
          placeholder="Unlimited"
        />

        <NumberField
          id="field-timeout"
          label="Timeout"
          helper="Timeout (seconds) for entire request including retries"
          value={generateConfig.timeout}
          onChange={(v) => updateGenerateConfig({ timeout: v })}
          placeholder="No timeout"
        />

        <NumberField
          id="field-attempt-timeout"
          label="Attempt Timeout"
          helper="Timeout (seconds) for any given attempt before retrying"
          value={generateConfig.attempt_timeout}
          onChange={(v) => updateGenerateConfig({ attempt_timeout: v })}
          placeholder="No timeout"
        />
      </div>

      {/* ===== GENERATION SECTION ===== */}
      <div id="generation" className={styles.section}>
        <div className={styles.sectionHeader}>Generation</div>

        <NumberField
          id="field-max-tokens"
          label="Max Tokens"
          helper="Maximum tokens that can be generated in the completion"
          value={generateConfig.max_tokens}
          onChange={(v) => updateGenerateConfig({ max_tokens: v })}
          placeholder="Model default"
        />

        <NumberField
          id="field-temperature"
          label="Temperature"
          helper="Sampling temperature (0-2). Higher = more random"
          value={generateConfig.temperature}
          onChange={(v) => updateGenerateConfig({ temperature: v })}
          placeholder="Model default"
          step={0.1}
        />

        <NumberField
          id="field-top-p"
          label="Top P"
          helper="Nucleus sampling probability mass"
          value={generateConfig.top_p}
          onChange={(v) => updateGenerateConfig({ top_p: v })}
          placeholder="Model default"
          step={0.1}
        />

        <NumberField
          id="field-top-k"
          label="Top K"
          helper="Sample from top K most likely next tokens"
          value={generateConfig.top_k}
          onChange={(v) => updateGenerateConfig({ top_k: v })}
          placeholder="Model default"
        />

        <NumberField
          id="field-frequency-penalty"
          label="Frequency Penalty"
          helper="Penalize tokens based on frequency (-2 to 2)"
          value={generateConfig.frequency_penalty}
          onChange={(v) => updateGenerateConfig({ frequency_penalty: v })}
          placeholder="Model default"
          step={0.1}
        />

        <NumberField
          id="field-presence-penalty"
          label="Presence Penalty"
          helper="Penalize new tokens based on presence (-2 to 2)"
          value={generateConfig.presence_penalty}
          onChange={(v) => updateGenerateConfig({ presence_penalty: v })}
          placeholder="Model default"
          step={0.1}
        />

        <NumberField
          id="field-seed"
          label="Seed"
          helper="Random seed for reproducibility"
          value={generateConfig.seed}
          onChange={(v) => updateGenerateConfig({ seed: v })}
          placeholder="Random"
        />

        <SelectField
          id="field-verbosity"
          label="Verbosity"
          helper="Response verbosity (GPT 5.x models only)"
          value={generateConfig.verbosity}
          options={VERBOSITY_OPTIONS}
          onChange={(v) => updateGenerateConfig({ verbosity: v })}
        />

        <SelectField
          id="field-effort"
          label="Effort"
          helper="Response thoroughness (varies by model; max requires Claude Opus 4.6+, xhigh requires Opus 4.7+)"
          value={generateConfig.effort}
          options={EFFORT_OPTIONS}
          onChange={(v) => updateGenerateConfig({ effort: v })}
        />
      </div>

      {/* ===== REASONING SECTION ===== */}
      <div id="reasoning" className={styles.section}>
        <div className={styles.sectionHeader}>Reasoning</div>

        <SelectField
          id="field-reasoning-effort"
          label="Reasoning Effort"
          helper="Constrains effort on reasoning (varies by provider/model)"
          value={generateConfig.reasoning_effort}
          options={REASONING_EFFORT_OPTIONS}
          onChange={(v) => updateGenerateConfig({ reasoning_effort: v })}
        />

        <NumberField
          id="field-reasoning-tokens"
          label="Reasoning Tokens"
          helper="Maximum tokens for reasoning (Anthropic/Google only)"
          value={generateConfig.reasoning_tokens}
          onChange={(v) => updateGenerateConfig({ reasoning_tokens: v })}
          placeholder="Model default"
        />

        <SelectField
          id="field-reasoning-summary"
          label="Reasoning Summary"
          helper="Summary of reasoning steps (OpenAI reasoning models only)"
          value={generateConfig.reasoning_summary}
          options={REASONING_SUMMARY_OPTIONS}
          onChange={(v) => updateGenerateConfig({ reasoning_summary: v })}
        />

        <SelectField
          id="field-reasoning-history"
          label="Reasoning History"
          helper="Include reasoning in chat message history"
          value={generateConfig.reasoning_history}
          options={REASONING_HISTORY_OPTIONS}
          onChange={(v) => updateGenerateConfig({ reasoning_history: v })}
        />
      </div>

      {/* ===== CACHE SECTION ===== */}
      <div id="cache" className={styles.section}>
        <div className={styles.sectionHeader}>Cache</div>

        <div className={fieldStyles.field}>
          <VscodeCheckbox
            id="field-cache-enabled"
            checked={cache.enabled}
            onChange={(e) => {
              const checked = eventChecked(e);
              cache.setEnabled(checked);
              if (checked) handleCacheEnabled();
            }}
          >
            Enable Caching
          </VscodeCheckbox>
          <VscodeFormHelper>
            Cache model responses to improve performance and reduce API costs
          </VscodeFormHelper>
        </div>

        {cache.enabled && (
          <div ref={cacheOptionsRef}>
            <TextField
              id="field-cache-expiry"
              label="Expiry"
              helper="Cache expiration (case-sensitive). Use a number followed by: s (seconds), m (minutes), h (hours), D (days), W (weeks), M (months), or Y (years)."
              value={cache.config.expiry}
              onChange={(v) => cache.updateConfig({ expiry: v })}
              placeholder="1W (default)"
              validate={validateCacheExpiry}
            />

            <div className={fieldStyles.field}>
              <VscodeLabel>Per Epoch</VscodeLabel>
              <VscodeFormHelper>
                Maintain separate cache entries per epoch
              </VscodeFormHelper>
              <VscodeCheckbox
                id="field-cache-per-epoch"
                checked={cache.config.per_epoch ?? true}
                onChange={(e) =>
                  cache.updateConfig({
                    per_epoch: eventChecked(e),
                  })
                }
              >
                Enabled
              </VscodeCheckbox>
            </div>
          </div>
        )}
      </div>

      {/* ===== BATCH SECTION ===== */}
      <div id="batch" className={styles.section}>
        <div className={styles.sectionHeader}>Batch</div>

        <div className={fieldStyles.field}>
          <VscodeCheckbox
            id="field-batch-enabled"
            checked={batch.enabled}
            onChange={(e) => {
              const checked = eventChecked(e);
              batch.setEnabled(checked);
              if (checked) handleBatchEnabled();
            }}
          >
            Enable Batch Processing
          </VscodeCheckbox>
          <VscodeFormHelper>
            Process multiple requests in batches for improved throughput
          </VscodeFormHelper>
        </div>

        {batch.enabled && (
          <div ref={batchOptionsRef}>
            <NumberField
              id="field-batch-size"
              label="Batch Size"
              helper="Number of requests per batch"
              value={batch.currentBatchSize}
              onChange={(v) => batch.updateConfig({ size: v })}
              placeholder="Default"
            />

            <NumberField
              id="field-batch-max-size"
              label="Max Size"
              helper="Maximum batch size allowed"
              value={batch.config.max_size}
              onChange={(v) => batch.updateConfig({ max_size: v })}
              placeholder="No limit"
            />

            <NumberField
              id="field-batch-max-batches"
              label="Max Batches"
              helper="Maximum number of batches to process"
              value={batch.config.max_batches}
              onChange={(v) => batch.updateConfig({ max_batches: v })}
              placeholder="No limit"
            />

            <NumberField
              id="field-batch-send-delay"
              label="Send Delay"
              helper="Delay (seconds) before sending batch"
              value={batch.config.send_delay}
              onChange={(v) => batch.updateConfig({ send_delay: v })}
              placeholder="0"
              step={0.1}
            />

            <NumberField
              id="field-batch-tick"
              label="Tick"
              helper="Tick interval (seconds) for batch processing"
              value={batch.config.tick}
              onChange={(v) => batch.updateConfig({ tick: v })}
              placeholder="Default"
              step={0.1}
            />

            <NumberField
              id="field-batch-max-check-failures"
              label="Max Check Failures"
              helper="Maximum consecutive check failures before abort"
              value={batch.config.max_consecutive_check_failures}
              onChange={(v) =>
                batch.updateConfig({ max_consecutive_check_failures: v })
              }
              placeholder="No limit"
            />
          </div>
        )}
      </div>
    </>
  );
};

interface TrustContentFieldProps {
  trusted: boolean;
  overridden: boolean;
  onChange: (trusted: boolean) => void;
}

const TrustContentField: FC<TrustContentFieldProps> = ({
  trusted,
  overridden,
  onChange,
}) => {
  const [confirming, setConfirming] = useState(false);

  const confirm = () => {
    setConfirming(false);
    onChange(true);
  };

  if (overridden) {
    return (
      <div className={fieldStyles.field}>
        <VscodeLabel>Trust Content</VscodeLabel>
        <VscodeFormHelper>
          Scout View is running in untrusted mode, so all model output is shown
          as plain text.
        </VscodeFormHelper>
      </div>
    );
  }

  return (
    <div className={fieldStyles.field}>
      <VscodeLabel>Trust Content</VscodeLabel>
      <VscodeFormHelper>
        Render model output as markdown, with syntax highlighting, media and
        links. When off, model output is shown as plain text. Untrusted
        transcripts are always shown as plain text.
      </VscodeFormHelper>
      {/* Remounted around the dialog so a cancelled check doesn't stick. */}
      <VscodeCheckbox
        key={String(confirming)}
        id="field-trust-content"
        checked={trusted}
        onChange={(e) => {
          if (eventChecked(e)) {
            setConfirming(true);
          } else {
            onChange(false);
          }
        }}
      >
        Render model output richly
      </VscodeCheckbox>
      <Modal
        show={confirming}
        onHide={() => setConfirming(false)}
        title="Trust Model Output?"
        footer={
          <>
            <VscodeButton secondary onClick={() => setConfirming(false)}>
              Cancel
            </VscodeButton>
            <VscodeButton onClick={confirm}>Trust Content</VscodeButton>
          </>
        }
      >
        <p>
          Model output will render as markdown, with media and links. Only
          enable this for content you trust.
        </p>
        <p>
          This changes <code>scout.yaml</code>, so it applies to everyone using
          this project.
        </p>
      </Modal>
    </div>
  );
};

const parseTags = (text: string): string[] =>
  text
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
