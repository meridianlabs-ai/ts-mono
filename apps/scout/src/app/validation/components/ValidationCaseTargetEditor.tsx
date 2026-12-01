import {
  VscodeRadio,
  VscodeRadioGroup,
  VscodeTextfield,
} from "@vscode-elements/react-elements";
import { FC, useState } from "react";

import type { JsonValue } from "@tsmono/inspect-common/types";
import { useDebouncedCallback } from "@tsmono/react/hooks";
import { valueAsString } from "@tsmono/util";

import { eventValue } from "../../utils/formEvents";

import { getTargetMode, toTargetMode, type TargetMode } from "./targetMode";

interface ValidationCaseTargetEditorProps {
  target?: JsonValue;
  onChange: (newTarget: string) => void;
}

/**
 * Editor component for modifying the target of a validation case.
 */
export const ValidationCaseTargetEditor: FC<
  ValidationCaseTargetEditorProps
> = ({ target, onChange }) => {
  const [mode, setMode] = useState<TargetMode>(() => getTargetMode(target));
  const [customValue, setCustomValue] = useState(() =>
    getTargetMode(target) === "other" ? valueAsString(target ?? "") : ""
  );
  // Track when user is typing to prevent sync from overwriting during debounce
  const [isTyping, setIsTyping] = useState(false);

  // Sync mode and customValue when target prop changes externally
  // (e.g., data loads, switching cases/sets, or after our save completes),
  // and once more when typing stops. Skip sync while the user is typing to
  // avoid overwriting during debounce.
  const [synced, setSynced] = useState({ target, isTyping });
  if (synced.target !== target || synced.isTyping !== isTyping) {
    setSynced({ target, isTyping });
    if (!isTyping) {
      const newMode = getTargetMode(target);
      setMode(newMode);
      setCustomValue(newMode === "other" ? valueAsString(target ?? "") : "");
    }
  }

  // Debounce only the text input changes
  const debouncedOnChange = useDebouncedCallback((value: string) => {
    // Call onChange first to update the cache before clearing the typing flag.
    onChange(value);
    setIsTyping(false);
  }, 600);

  const handleRadioChange = (value: string) => {
    const newMode = toTargetMode(value);
    setMode(newMode);

    if (newMode === "other") {
      // When switching to "other", propagate empty string as sentinel immediately
      // This distinguishes "other selected" from "never selected"
      onChange(customValue || "");
    } else {
      // Radio changes fire immediately (no debounce)
      onChange(newMode);
    }
  };

  const handleCustomValueChange = (value: string) => {
    setIsTyping(true); // Set typing flag to prevent sync during debounce
    setCustomValue(value); // Update UI immediately
    debouncedOnChange(value); // Debounce the parent callback
  };

  return (
    <div>
      <VscodeRadioGroup onChange={(e) => handleRadioChange(eventValue(e))}>
        <VscodeRadio
          name="target-mode"
          label="True"
          value="true"
          checked={mode === "true"}
        />
        <VscodeRadio
          name="target-mode"
          label="False"
          value="false"
          checked={mode === "false"}
        />
        <VscodeRadio
          name="target-mode"
          label="Other"
          value="other"
          checked={mode === "other"}
        />
      </VscodeRadioGroup>

      {mode === "other" && (
        <VscodeTextfield
          value={customValue}
          placeholder="Enter target value"
          onInput={(e) => handleCustomValueChange(eventValue(e))}
          style={{ marginTop: "8px" }}
        />
      )}
    </div>
  );
};
