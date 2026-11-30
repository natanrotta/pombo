import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/shared/components/ui/AppModal";
import type { OfficialMedia } from "@/modules/official";
import { TemplateForm } from "@/modules/templates/presentation/components/TemplateForm";
import { TemplatePickerList } from "@/modules/templates/presentation/components/TemplatePickerList";
import {
  isFilled,
  type FilledTemplate,
} from "@/modules/templates/presentation/utils/fillTemplate";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

interface TemplatePickerProps {
  deviceId: string;
  isOpen: boolean;
  onClose: () => void;
  /** What the last button does: send it, or just use it. */
  submitLabel: string;
  onSubmit: (filled: FilledTemplate) => void;
}

/** Two steps: choose one of the templates that can be sent, then fill it in. */
export function TemplatePicker({
  deviceId,
  isOpen,
  onClose,
  submitLabel,
  onSubmit,
}: TemplatePickerProps) {
  const { t } = useTranslation("templates");
  const { t: tc } = useTranslation("common");
  const [filled, setFilled] = useState<FilledTemplate | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const handleSelect = useCallback((template: MessageTemplate) => {
    setShowErrors(false);
    setFilled({ template, variables: {}, headerMedia: null });
  }, []);
  const handleBack = useCallback(() => setFilled(null), []);
  const handleClose = useCallback(() => {
    setFilled(null);
    onClose();
  }, [onClose]);
  const handleChangeVariable = useCallback(
    (key: string, value: string) =>
      setFilled(
        (current) =>
          current && {
            ...current,
            variables: { ...current.variables, [key]: value },
          },
      ),
    [],
  );
  const handleChangeMedia = useCallback(
    (headerMedia: OfficialMedia | null) =>
      setFilled((current) => current && { ...current, headerMedia }),
    [],
  );

  const handleSubmit = () => {
    if (!filled) return;
    if (!isFilled(filled)) {
      setShowErrors(true);
      return;
    }
    onSubmit(filled);
    handleClose();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title={filled ? filled.template.name : t("picker.title")}
      size="lg"
      scrollBehavior="inside"
      primaryActionLabel={filled ? submitLabel : undefined}
      onPrimaryAction={filled ? handleSubmit : undefined}
      onCancelAction={filled ? handleBack : undefined}
      cancelActionLabel={filled ? tc("actions.back") : undefined}
    >
      {filled ? (
        <TemplateForm
          deviceId={deviceId}
          filled={filled}
          showErrors={showErrors}
          onChangeVariable={handleChangeVariable}
          onChangeMedia={handleChangeMedia}
        />
      ) : (
        <TemplatePickerList deviceId={deviceId} onSelect={handleSelect} />
      )}
    </AppModal>
  );
}
